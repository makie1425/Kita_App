<?php

namespace App\Services;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class SaleCheckout
{
    public static function rules(string $itemsKey = 'items'): array
    {
        return [
            'uuid' => ['required', 'string', 'max:30', 'regex:/^[A-Za-z0-9][A-Za-z0-9_-]*$/'],
            $itemsKey => ['required', 'array', 'min:1', 'max:500'],
            $itemsKey.'.*.productId' => ['required', 'integer', 'min:1', 'distinct'],
            $itemsKey.'.*.qty' => ['required', 'integer', 'min:1', 'max:1000000'],
            $itemsKey.'.*.unitBarcodes' => ['sometimes', 'array', 'max:1000'],
            $itemsKey.'.*.unitBarcodes.*' => ['string', 'max:80', 'distinct'],
            $itemsKey.'.*.manualLookupQty' => ['sometimes', 'required', 'integer', 'min:0'],
            $itemsKey.'.*.overridden' => ['sometimes', 'boolean'],
            $itemsKey.'.*.overrideUnitPrice' => ['sometimes', 'required', 'numeric', 'min:0.01', 'max:99999999.99', 'decimal:0,2'],
            $itemsKey.'.*.overrideReason' => ['sometimes', 'nullable', 'string', 'max:500'],
            'discountType' => ['sometimes', 'in:none,employee,senior,pwd'],
            // Display totals are optional; reject malformed values but never trust them.
            'total' => ['sometimes', 'required', 'numeric', 'min:0', 'max:99999999.99', 'decimal:0,2'],
        ];
    }

    public static function cents(mixed $amount): int
    {
        return (int) round((float) $amount * 100);
    }

    /** Must run inside the caller's database transaction. */
    public static function prepare(Request $request, array $data, string $itemsKey = 'items'): array
    {
        abort_unless($request->user(), 401);
        // Serialize checkout against account deactivation as well as other checkouts.
        WorkspaceWrite::requireId();
        $account = WorkspaceRead::table('users')->where('id', $request->user()->id)->where('role', $request->user()->role)->lockForUpdate()->first();
        abort_unless($account && strtolower($account->status ?? 'Active') === 'active', 403, 'This account is inactive.');
        abort_if(DB::table('transactions')->where('uuid', $data['uuid'])->exists(), 409, 'This transaction has already been saved.');

        $discountType = $data['discountType'] ?? 'none';
        $promotions = WorkspaceRead::table('promotions')->where('startDate', '<=', now()->toDateString())
            ->where('endDate', '>=', now()->toDateString())->whereNull('endedAt')->orderBy('id')->get();
        $promotionProducts = WorkspaceRead::table('promotion_products')->whereIn('promotionId', $promotions->pluck('id'))->get()->groupBy('promotionId');
        $lines = $overrides = $unitSales = [];
        $subtotal = $total = 0;
        $breakdown = ['promotionDiscount'=>0,'customerDiscount'=>0,'overrideDiscount'=>0];
        foreach (collect($data[$itemsKey])->sortBy('productId') as $item) {
            $manualLookupQty = array_key_exists('manualLookupQty', $item) ? (int) $item['manualLookupQty'] : null;
            if ($manualLookupQty !== null && $manualLookupQty > $item['qty']) {
                throw ValidationException::withMessages([$itemsKey => 'Manual lookup quantity cannot exceed the sold quantity.']);
            }
            $product = WorkspaceRead::table('products')->where('id', $item['productId'])->lockForUpdate()->first();
            if (! $product || $product->status !== 'Active' || $product->archivedAt !== null
                || ! WorkspaceRead::table('categories')->where('name', $product->category)->where('status', 'Active')->whereNull('archivedAt')->exists()) {
                throw ValidationException::withMessages([$itemsKey => 'A cart product is unavailable for sale.']);
            }
            $availability = InventoryAvailability::assertSellable($product, (int) $item['qty'], $itemsKey);
            // Units scanned by their own barcode must be in stock; they are marked sold when the sale is saved.
            $unitCodes = array_values(array_unique($item['unitBarcodes'] ?? []));
            if ($unitCodes) {
                if (count($unitCodes) > (int) $item['qty']) throw ValidationException::withMessages([$itemsKey => 'More unit barcodes than the sold quantity.']);
                $inStock = WorkspaceRead::table('product_unit_barcodes')->where('productId', $product->id)->where('status', 'In Stock')->whereIn('barcode', $unitCodes)->lockForUpdate()->pluck('barcode')->all();
                if (count($inStock) !== count($unitCodes)) throw ValidationException::withMessages([$itemsKey => 'A scanned unit barcode is not in stock (already sold or unknown).']);
                $unitSales[] = [$product->id, $unitCodes];
            }
            // FIFO: the oldest sellable batch sets the price, and one line cannot straddle two different prices.
            $salePrice = $availability['price'] ?? $product->price;
            if ($salePrice === null || ! is_numeric($salePrice)) {
                throw ValidationException::withMessages([$itemsKey => 'A cart product has an invalid selling price.']);
            }
            if (($availability['priceRunQty'] ?? null) !== null && (int) $item['qty'] > $availability['priceRunQty']) {
                throw ValidationException::withMessages([$itemsKey => 'Only '.$availability['priceRunQty'].' units of '.($product->name ?? 'this product').' are left at the current price of ₱'.number_format((float) $salePrice, 2).'. Sell those first, then add the rest at the next batch price.']);
            }
            $unitPrice = self::cents($salePrice);
            if ($unitPrice <= 0) {
                throw ValidationException::withMessages([$itemsKey => ($product->name ?? 'A cart product').' has no selling price yet and cannot be sold.']);
            }
            if ($unitPrice > 9999999999) {
                throw ValidationException::withMessages([$itemsKey => 'A cart product has an invalid selling price.']);
            }
            $base = $unitPrice * $item['qty'];
            // An override is applied first, followed by the selected discount priority.
            $effectiveUnit = $unitPrice;
            if ($item['overridden'] ?? false) {
                if (isset($item['overrideUnitPrice'])) {
                    $effectiveUnit = self::cents($item['overrideUnitPrice']);
                    $reason = trim((string) ($item['overrideReason'] ?? ''));
                    $cost = self::cents($product->unitPrice ?? 0);
                    if ($effectiveUnit >= $unitPrice || $effectiveUnit < $cost) {
                        throw ValidationException::withMessages([$itemsKey => 'The override price must be below the regular price and not below the cost price.']);
                    }
                    if ($reason === '') {
                        throw ValidationException::withMessages([$itemsKey => 'A reason is required for price overrides.']);
                    }
                } else {
                    // Older screens send no price: keep the previous fixed 15% override.
                    $effectiveUnit = (int) round($unitPrice * 85 / 100);
                    $reason = '';
                }
                $overrides[] = ['productId' => $product->id, 'regularPrice' => $unitPrice / 100, 'newPrice' => $effectiveUnit / 100, 'qty' => (int) $item['qty'], 'reason' => $reason];
            }
            $promotion = $promotions->first(fn ($promo) => (($promo->type === 'Category-Wide' && $promo->category === $product->category)
                || ($promotionProducts->get($promo->id)?->contains('productId', $product->id) ?? false)) && PromotionEligibility::reason($availability,$promo->type)===null);
            $rate = $promotion ? (float) $promotion->discountPct : 0;
            if ($rate < 0 || $rate > 100) throw ValidationException::withMessages([$itemsKey=>'A product promotion has an invalid discount.']);
            if ($base>9999999999) throw ValidationException::withMessages([$itemsKey=>'The order amount is too large.']);
            $calculated=DiscountCalculation::line($base,$effectiveUnit*$item['qty'],$rate,$discountType);
            $net=$calculated['net'];
            foreach($breakdown as $key=>$value)$breakdown[$key]+=$calculated[$key];
            $subtotal += $base;
            $total += $net;
            if ($subtotal > 9999999999 || $total > 9999999999) {
                throw ValidationException::withMessages([$itemsKey => 'The order amount is too large.']);
            }
            $lines[] = ['productId' => $product->id, 'name' => InventoryRules::productLabel($product),
                'stockId' => (string) $product->id, 'unit' => $product->stockUnit ?? $product->unit,
                'qty' => (int) $item['qty'], 'unitPrice' => $unitPrice / 100,
                'manualLookupQty' => $manualLookupQty,
                'entryMethod' => $manualLookupQty === null ? null : ($manualLookupQty === 0 ? 'Barcode' : ($manualLookupQty === (int) $item['qty'] ? 'Manual lookup' : 'Mixed')),
                'promotionDiscount'=>$calculated['promotionDiscount']/100,'customerDiscount'=>$calculated['customerDiscount']/100,'overrideDiscount'=>$calculated['overrideDiscount']/100,
                'discountAmount' => ($base - $net) / 100, 'lineTotal' => $net / 100, 'stockBefore' => (int) $product->stock];
        }
        $approval = DiscountApproval::verify($request, $subtotal - $total);

        return ['lines' => $lines, 'unitSales' => $unitSales, 'overrides' => $overrides, 'subtotal' => $subtotal, 'total' => $total,
            'breakdown'=>$breakdown,'discount' => $subtotal - $total, 'discountType' => $discountType, 'approval' => $approval];
    }

    public static function save(Request $request, array $data, array $sale, string $status, string $paymentMode, int $tendered = 0, ?string $exchangeOriginal = null, int $exchangeCredit = 0, bool $notify = true): array
    {
        $paid = $status === 'Unused' ? $sale['total'] : 0;
        WorkspaceWrite::requireId();
        $record = WorkspaceWrite::owned([
            'uuid' => $data['uuid'], 'status' => $status, 'cashier' => $request->user()->name,
            'cashierId' => $request->user()->id, 'cashierRole' => $request->user()->role, 'cashierEmail' => $request->user()->email,
            'date' => now()->toDateString(), 'refundDate' => null,
            'subtotal' => $sale['subtotal'] / 100, 'discountAmount' => $sale['discount'] / 100,
            'promotionDiscount'=>($sale['breakdown']['promotionDiscount']??0)/100,'customerDiscount'=>($sale['breakdown']['customerDiscount']??0)/100,'overrideDiscount'=>($sale['breakdown']['overrideDiscount']??0)/100,
            'discountType' => $sale['discountType'], 'total' => $sale['total'] / 100,
            'paymentMode' => $paymentMode, 'tendered' => $tendered / 100, 'paid' => $paid / 100,
            'changeAmount' => ($status === 'Unused' ? $tendered - $paid : 0) / 100, 'referenceNo' => null,
            'exchangeOriginalUuid' => $exchangeOriginal, 'exchangeCredit' => $exchangeCredit / 100,
        ]);
        DB::table('transactions')->insert($record);
        $record['transactionNumber'] = TransactionNumber::assign($data['uuid'], $record['date']);
        foreach ($sale['lines'] as $line) {
            $before = $line['stockBefore'];
            unset($line['stockBefore']);
            $changed = WorkspaceRead::table('products')->where('id', $line['productId'])->where('stock', '>=', $line['qty'])->decrement('stock', $line['qty']);
            if ($changed !== 1) {
                throw ValidationException::withMessages(['items' => 'Stock changed. Please refresh the cart and try again.']);
            }
            DB::table('transaction_lines')->insert(WorkspaceWrite::owned($line + ['transaction_uuid' => $data['uuid'], 'created_at' => now(), 'updated_at' => now()]));
            StockMovement::record($line['productId'], $before, $before - $line['qty'], $exchangeOriginal ? 'exchange_replacement' : ($status === 'Unused' ? 'checkout' : 'payment_reservation'), $data['uuid'], $request->user());
        }
        foreach ($sale['unitSales'] ?? [] as [$unitProductId, $unitCodes]) {
            WorkspaceRead::table('product_unit_barcodes')->where('productId', $unitProductId)->where('status', 'In Stock')->whereIn('barcode', $unitCodes)
                ->update(['status' => 'Sold', 'transaction_uuid' => $data['uuid']]);
        }
        DiscountApproval::record($data['uuid'], $sale['approval']);
        foreach ($sale['overrides'] ?? [] as $override) {
            InventoryRules::audit($request->user()->name, 'Price override', $data['uuid'], (string) $override['regularPrice'],
                json_encode($override + ['managerId' => $sale['approval']['manager_id'] ?? null]));
        }
        if ($status === 'Unused') {
            self::recordSales($data['uuid']);
        }
        self::audit($request->user()->name, $status === 'Unused' ? 'Checkout' : 'Payment reserved', $data['uuid'], null, $status, $notify);

        return $record + ['change' => $record['changeAmount'], 'lines' => $sale['lines']];
    }

    public static function recordSales(string $uuid, ?int $workspaceId = null): void
    {
        $transaction = DB::table('transactions')->where('uuid', $uuid)->first();
        abort_unless($transaction && (! config('workspaces.enabled') || $transaction->workspace_id), 403);
        if (config('workspaces.enabled')) {
            abort_unless($workspaceId === null || $workspaceId === (int) $transaction->workspace_id, 403);
            $workspaceId = (int) $transaction->workspace_id;
        }
        $lines = DB::table('transaction_lines')->where('transaction_uuid', $uuid);
        if (config('workspaces.enabled')) $lines->where('workspace_id', $workspaceId);
        foreach ($lines->get() as $line) {
            $values = ['date' => now()->toDateString(), 'hour' => (int) now()->format('G'),
                'productId' => $line->productId, 'qty' => $line->qty, 'amount' => $line->lineTotal];
            if (config('workspaces.enabled')) $values['workspace_id'] = $workspaceId;
            DB::table('sales_log')->insert($values);
        }
    }

    public static function audit(string $user, string $action, string $record, ?string $before, string $after, bool $notify = true): void
    {
        $transaction = DB::table('transactions')->where('uuid', $record)->first();
        $values = ['ts' => now(), 'user' => $user, 'action' => $action, 'record' => $record,
            'beforeValue' => $before, 'afterValue' => $after];
        if (config('workspaces.enabled')) {
            abort_unless($transaction && $transaction->workspace_id, 403);
            $values['workspace_id'] = $transaction->workspace_id;
        }
        DB::table('audit_logs')->insert($values);
        if ($notify && in_array($action, ['Checkout', 'Payment reserved', 'Payment confirmed', 'Payment reservation released'], true)) {
            $owner = $transaction ? WorkflowNotifications::owner($transaction->cashierId, $transaction->cashierRole) : null;
            if ($owner) {
                WorkflowNotifications::send([$owner], auth()->user() ?? $owner, $action, 'Transaction '.$record.': '.$after.'.', 'activity', $record);
            }
        }
    }
}
