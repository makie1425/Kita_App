<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use PDO;
use App\Services\WorkspaceRead;
use Throwable;

class KitaDataController extends Controller
{
    public function __invoke(): JsonResponse
    {
        $started = hrtime(true);
        $timings = [];
        $measure = function (string $name, callable $read) use (&$timings) {
            $before = hrtime(true);
            $dbBefore = DB::connection()->totalQueryDuration();
            $result = $read();
            $timings[] = sprintf('%s;dur=%.1f;desc="db %.1f"', $name,
                (hrtime(true) - $before) / 1e6,
                DB::connection()->totalQueryDuration() - $dbBefore);
            return $result;
        };
        // Verify membership once for this read request, not for every catalog query.
        // Never reuse the snapshot across requests or inventory writes.
        request()->attributes->set('workspace_scope_snapshot', true);
        try {
            if (request()->user()->normalizedRole() === 'super_admin') {
                $admins = DB::table('users')->where('role', 'admin');
                if (config('workspaces.enabled')) {
                    $workspaceId = WorkspaceRead::id();
                    $admins->where('workspace_id', $workspaceId ?: -1);
                }
                return response()->json([
                    'BUSINESS_DATE' => now()->toDateString(),
                    'USERS' => ['cashier' => [], 'manager' => [], 'admin' => $admins->orderBy('id')->get(['id','name','username','email','status','createdBy'])->toArray(), 'superadmin' => []],
                    'NOTIFICATIONS' => \App\Services\NotificationAccess::owned(request()->user())->orderByDesc('id')->limit(50)->get(['id','type','priority','message'])->toArray(),
                ] + array_fill_keys(['CATEGORIES','PRODUCTS','EXPIRING_BATCHES','BRANDS','SUBCATEGORIES','PRODUCT_UNITS','SUPPLIERS','ITEM_REQUESTS','PURCHASE_ORDERS','RECEIVING_RECORDS','ADJUSTMENTS','PROMOTIONS','AUDIT_LOGS','FIELD_VERSION_HISTORY','SALES_LOG','TRANSACTIONS'], []) + ['EXPIRY_ALERT_DAYS' => 30, 'BATCH_RECALL' => ['batch' => '', 'lot' => '', 'product' => '', 'affected' => []]])->header('Cache-Control', 'private, no-store');
            }
            $pdo = DB::connection()->getPdo();
            $cashierOnly = config('workspaces.enabled') && request()->user()->normalizedRole() === 'cashier';

            $payload = [
                'BUSINESS_DATE' => now()->toDateString(),
                'CATEGORIES' => $measure('categories', fn () => $this->rows($pdo, ['table'=>'categories','columns'=>['name','status','classification','archivedAt','archivedBy'],'order'=>'created_at DESC, name'])),
                'PRODUCTS' => $measure('products', fn () => $this->products($pdo)),
                'EXPIRING_BATCHES' => $cashierOnly ? [] : $measure('expiry', fn () => \App\Services\ExpiryMonitoring::batches()),
                'EXPIRY_ALERT_DAYS' => $measure('expiry_settings', fn () => \App\Services\ExpiryMonitoring::days()),
                'BRANDS' => $measure('brands', fn () => WorkspaceRead::table('brands')->orderByDesc('id')->get()),
                'PRODUCT_UNITS' => $measure('units', fn () => WorkspaceRead::table('product_units')->orderBy('name')->get(['kind', 'name'])),
                'SUBCATEGORIES' => $measure('subcategories', fn () => WorkspaceRead::table('subcategories')->orderByDesc('id')->get()),
                'SUPPLIERS' => $cashierOnly ? [] : $measure('suppliers', fn () => $this->suppliers($pdo)),
                'ITEM_REQUESTS' => $cashierOnly ? [] : $measure('requests', fn () => $this->itemRequests($pdo)),
                'PURCHASE_ORDERS' => $cashierOnly ? [] : $measure('orders', fn () => $this->purchaseOrders($pdo)),
                'RECEIVING_RECORDS' => $cashierOnly ? [] : $measure('receiving', fn () => $this->receivingRecords($pdo)),
                'ADJUSTMENTS' => $cashierOnly ? [] : $measure('adjustments', fn () => $this->adjustments($pdo)),
                'PROMOTIONS' => $measure('promotions', fn () => $this->promotions($pdo)),
                'USERS' => $measure('users', fn () => $this->users($pdo)),
                'AUDIT_LOGS' => $cashierOnly ? [] : $measure('audit', fn () => $this->auditLogs($pdo)),
                'FIELD_VERSION_HISTORY' => $cashierOnly ? [] : $measure('versions', fn () => $this->rows($pdo, ['table'=>'field_version_history','columns'=>['field','record','oldValue','newValue','user','ts','reason'],'order'=>'ts DESC, id DESC'])),
                'NOTIFICATIONS' => $measure('notifications', fn () => \App\Services\NotificationAccess::owned(request()->user())->orderByDesc('id')->limit(50)->get(['id', 'type', 'priority', 'message'])->toArray()),
                'SALES_LOG' => $cashierOnly ? [] : $measure('sales', fn () => $this->numericRows($pdo, ['table'=>'sales_log','columns'=>['date','hour','productId','qty','amount'],'order'=>'date, hour, id'], ['hour', 'productId', 'qty', 'amount'])),
                'TRANSACTIONS' => $measure('transactions', fn () => $this->transactions($pdo)),
                'PERMISSIONS' => collect(['promotions', 'manager_accounts', 'cashier_accounts', 'item_requests', 'purchase_orders', 'receiving', 'inventory_adjustments', 'checkout', 'refunds', 'analytics', 'approvals'])->mapWithKeys(fn ($module) => [$module => \App\Services\Permission::allows(request()->user()->role, $module, request()->user()->workspace_id ? (int) request()->user()->workspace_id : null)])->all(),
                'PRODUCT_BATCHES' => $cashierOnly ? [] : $measure('batches', fn () => $this->productBatches()),
                'UNIT_BARCODES' => \Illuminate\Support\Facades\Schema::hasTable('product_unit_barcodes') ? $measure('unit_barcodes', fn () => WorkspaceRead::table('product_unit_barcodes')->orderBy('id')->get(['productId', 'receiptId', 'barcode', 'status'])->map(fn ($r) => (array) $r)->all()) : [],
                'BATCH_RECALL' => $cashierOnly ? ['batch'=>'','lot'=>'','product'=>'','affected'=>[]] : $measure('recalls', fn () => $this->batchRecall($pdo)),
            ];
            if (request()->user()->normalizedRole() === 'cashier') {
                $payload['PRODUCTS'] = array_values(array_filter($payload['PRODUCTS'],
                    fn (array $product) => ! \App\Services\InventoryAvailability::requiresBarcodeRegistration($product)));
            }
            return response()->json($payload)->header('Cache-Control','private, no-store')
                ->header('Server-Timing', implode(', ', array_merge([
                    sprintf('catalog;dur=%.1f', (hrtime(true)-$started)/1e6),
                ], $timings)));
        } catch (Throwable $e) {
            report($e);

            return response()->json([
                'error' => 'Database connection/query failed.',
                'message' => 'The requested data could not be loaded. Please try again.',
            ], 500);
        } finally {
            request()->attributes->remove('workspace_scope_snapshot');
            request()->attributes->remove('workspace_verified_scopes');
        }
    }

    private function rows(PDO $pdo, array $spec): array
    {
        $query=WorkspaceRead::table($spec['table']);
        foreach(explode(',', $spec['order']) as $order){
            $parts=preg_split('/\s+/',trim($order));$query->orderBy($parts[0],$parts[1]??'asc');
        }
        return $query->get($spec['columns'])->map(fn($row)=>(array)$row)->all();
    }

    private function numericRows(PDO $pdo, array $spec, array $fields): array
    {
        return array_map(fn(array $row):array=>$this->numericRow($row,$fields),$this->rows($pdo,$spec));
    }

    private function numericRow(array $row, array $fields): array
    {
        foreach ($fields as $field) {
            if (array_key_exists($field, $row) && $row[$field] !== null && is_numeric($row[$field])) {
                $row[$field] += 0;
            }
        }

        return $row;
    }

    private function jsonValue(mixed $value, mixed $fallback): mixed
    {
        if ($value === null || $value === '') {
            return $fallback;
        }

        $decoded = json_decode((string) $value, true);

        return json_last_error() === JSON_ERROR_NONE ? $decoded : $fallback;
    }

    private function products(PDO $pdo): array
    {
        return \App\Services\InventoryAvailability::products($this->numericRows(
            $pdo,
            ['table'=>'products','columns'=>['description','manufacturer','brandId','subcategoryId','size','sizeUnit','id','name','category','vatClass','price','cost','unitPrice','registrationQuantity','stock','minStock','unit','status','batch','lot','expiry','barcode','supplierId','parentId','variantLabel','purchaseUnit','stockUnit','conversionFactor','barcodeStatus','archivedAt','archivedBy'],'order'=>'created_at DESC, id DESC'],
            ['id', 'price', 'cost', 'unitPrice', 'registrationQuantity', 'stock', 'minStock', 'supplierId', 'parentId', 'conversionFactor']
        ), true);
    }

    /** Batches that still hold stock, oldest-sold-first, with the selling price each one is sold at. */
    private function productBatches(): array
    {
        if (! \Illuminate\Support\Facades\Schema::hasColumn('inventory_batches', 'sellingPrice')) return [];
        return WorkspaceRead::table('inventory_batches as b')->join('products as p', 'p.id', '=', 'b.productId')
            ->where('b.quantityRemaining', '>', 0)
            ->orderBy('b.productId')->orderByRaw('CASE WHEN b.expiryDate IS NULL THEN 1 ELSE 0 END')->orderBy('b.expiryDate')->orderBy('b.receivedDate')->orderBy('b.id')
            ->get(['b.id', 'b.productId', 'b.receivedDate', 'b.expiryDate', 'b.batchNumber', 'b.receiptId', 'b.quantityRemaining', 'b.unitCost', 'b.sellingPrice', 'b.recalled', 'b.barcodePending', 'p.price as productPrice'])
            ->map(fn ($row) => (array) $row)->all();
    }

    private function suppliers(PDO $pdo): array
    {
        $suppliers = array_map(function (array $row): array {
            $row = $this->numericRow($row, ['id']);
            $row['callbackLog'] = $this->jsonValue($row['callbackLog'], []);
            $row['products'] = [];
            $row['categories'] = [];

            return $row;
        }, $this->rows($pdo, ['table'=>'suppliers','columns'=>['id','name','status','contact','phone','email','address','category','notes','archivedAt','archivedBy','callbackLog'],'order'=>'id DESC']));

        $index = [];
        foreach ($suppliers as $key => $supplier) {
            $index[(int) $supplier['id']] = $key;
        }

        // A deploy that has not run the supplier_categories migration yet must not break the whole catalog.
        foreach (\Illuminate\Support\Facades\Schema::hasTable('supplier_categories') ? $this->rows($pdo, ['table'=>'supplier_categories','columns'=>['supplierId','category'],'order'=>'supplierId, category']) : [] as $link) {
            if (array_key_exists((int) $link['supplierId'], $index)) $suppliers[$index[(int) $link['supplierId']]]['categories'][] = $link['category'];
        }

        foreach ($this->rows($pdo, ['table'=>'supplier_products','columns'=>['supplierId','productId','costPrice','preferred'],'order'=>'supplierId, productId']) as $product) {
            $supplierId = (int) $product['supplierId'];
            if (! array_key_exists($supplierId, $index)) {
                continue;
            }

            $suppliers[$index[$supplierId]]['products'][] = [
                'productId' => (int) $product['productId'],
                'costPrice' => $product['costPrice'] === null ? null : $product['costPrice'] + 0,
                'preferred' => (bool) $product['preferred'],
            ];
        }

        return $suppliers;
    }

    private function itemRequests(PDO $pdo): array
    {
        $requests = $this->rows($pdo, ['table'=>'item_requests','columns'=>['id','category','status','dateRequested','requestedBy','adminNote','disapprovalReason','poId'],'order'=>'dateRequested DESC, id DESC']);
        $index = [];

        foreach ($requests as $key => $request) {
            $requests[$key]['lines'] = [];
            $index[$request['id']] = $key;
        }

        foreach ($this->rows($pdo, ['table'=>'item_request_lines','columns'=>['requestId','productId','name','qty','supplierId','confirmedQty','editedQty'],'order'=>'id']) as $line) {
            $requestId = $line['requestId'];
            if (! array_key_exists($requestId, $index)) {
                continue;
            }

            unset($line['requestId']);
            $requests[$index[$requestId]]['lines'][] = $this->numericRow($line, ['productId', 'qty', 'supplierId', 'confirmedQty', 'editedQty']);
        }

        return $requests;
    }

    private function purchaseOrders(PDO $pdo): array
    {
        $orders = array_map(function (array $row): array {
            $row = $this->numericRow($row, ['supplierId', 'orderedValue', 'deliveredValue', 'invoicedValue', 'paidValue', 'outstandingValue', 'cancelledValue', 'confirmedQty']);
            $row['supplierCallback'] = $this->jsonValue($row['supplierCallback'], null);
            $row['receivingRecordIds'] = $this->jsonValue($row['receivingRecordIds'], []);
            $row['lines'] = [];

            return $row;
        }, $this->rows($pdo, ['table'=>'purchase_orders','columns'=>['id','itemRequestId','supplierId','status','supplierCallback','orderedValue','deliveredValue','invoicedValue','paidValue','outstandingValue','cancelledValue','receivingRecordIds','created','confirmedQty'],'order'=>'created DESC, id DESC']));

        $index = [];
        foreach ($orders as $key => $order) {
            $index[$order['id']] = $key;
        }

        foreach ($this->rows($pdo, ['table'=>'purchase_order_lines','columns'=>['poId','productId','name','orderedQty','unitCost','lineTotal','deliveredQty','outstandingAction'],'order'=>'id']) as $line) {
            $poId = $line['poId'];
            if (! array_key_exists($poId, $index)) {
                continue;
            }

            unset($line['poId']);
            $orders[$index[$poId]]['lines'][] = $this->numericRow($line, ['productId', 'orderedQty', 'unitCost', 'lineTotal', 'deliveredQty']);
        }

        return $orders;
    }

    private function receivingRecords(PDO $pdo): array
    {
        $records = array_map(function (array $row): array {
            $row['discrepancy'] = (bool) $row['discrepancy'];
            $row['lines'] = [];

            return $row;
        }, $this->rows($pdo, ['table'=>'receiving_records','columns'=>['id','poId','date','deliveryStatus','discrepancy','discrepancyType','supplierContact','outcome','adminApproval','barcodeAssignment'],'order'=>'date DESC, id DESC']));

        $index = [];
        foreach ($records as $key => $record) {
            $index[$record['id']] = $key;
        }

        foreach ($this->rows($pdo, ['table'=>'receiving_record_lines','columns'=>['receivingId','productId','poQty','deliveredQty','invoiceQty','conditionText'],'order'=>'id']) as $line) {
            $receivingId = $line['receivingId'];
            if (! array_key_exists($receivingId, $index)) {
                continue;
            }

            $records[$index[$receivingId]]['lines'][] = [
                'productId' => (int) $line['productId'],
                'poQty' => (int) $line['poQty'],
                'deliveredQty' => (int) $line['deliveredQty'],
                'invoiceQty' => (int) $line['invoiceQty'],
                'condition' => $line['conditionText'],
            ];
        }

        return $records;
    }

    private function adjustments(PDO $pdo): array
    {
        return array_map(function (array $row): array {
            $row = $this->numericRow($row, ['productId', 'qtyChange']);

            return $row;
        }, $this->rows($pdo, ['table'=>'adjustments','columns'=>['id','productId','qtyChange','reason','status','comment','remarks','date'],'order'=>'date DESC, id DESC']));
    }

    private function promotions(PDO $pdo): array
    {
        $promotions = $this->numericRows($pdo, ['table'=>'promotions','columns'=>['id','name','type','occasionName','discountPct','startDate','endDate','category','endedAt','endedBy'],'order'=>'id DESC'], ['id', 'discountPct']);
        $index = [];

        foreach ($promotions as $key => $promotion) {
            $promotions[$key]['productIds'] = [];
            $index[(int) $promotion['id']] = $key;
        }

        foreach ($this->rows($pdo, ['table'=>'promotion_products','columns'=>['promotionId','productId'],'order'=>'promotionId, productId']) as $product) {
            $promotionId = (int) $product['promotionId'];
            if (array_key_exists($promotionId, $index)) {
                $promotions[$index[$promotionId]]['productIds'][] = (int) $product['productId'];
            }
        }

        return $promotions;
    }

    private function users(PDO $pdo): array
    {
        $users = ['cashier' => [], 'manager' => [], 'admin' => [], 'superadmin' => []];

        foreach (WorkspaceRead::table('users')->orderBy('role')->orderBy('id')->get(['role','id','name','username','email','status','refundLimit','schedule','createdBy']) as $record) {
            $user = (array) $record;
            $role = (new User(['role' => $user['role']]))->normalizedRole();
            if ($role === 'super_admin') {
                $role = 'superadmin';
            }
            unset($user['role']);
            $users[$role] ??= [];
            $users[$role][] = $this->numericRow($user, ['id', 'refundLimit']);
        }

        if (request()->user()->normalizedRole() === 'cashier' && ($workspaceId = WorkspaceRead::id())) {
            $managerId = WorkspaceRead::managerId($workspaceId);
            if ($managerId) {
                $users['manager'] = DB::table('users')->where('id', $managerId)
                    ->where('role', 'manager')->where('workspace_id', $workspaceId)
                    ->whereRaw("LOWER(COALESCE(status, 'Active')) = 'active'")
                    ->get(['id', 'name', 'status'])->map(fn ($manager) => [
                        'id' => (int) $manager->id, 'name' => $manager->name, 'status' => $manager->status,
                    ])->all();
            }
        }

        return $users;
    }

    private function auditLogs(PDO $pdo): array
    {
        if (config('workspaces.enabled') && request()->user()->normalizedRole() === 'super_admin') return [];
        return array_map(fn (array $row): array => [
            'ts' => $row['ts'],
            'user' => $row['user'],
            'action' => $row['action'],
            'record' => $row['record'],
            'before' => $row['beforeValue'],
            'after' => $row['afterValue'],
        ], $this->rows($pdo, ['table'=>'audit_logs','columns'=>['ts','user','action','record','beforeValue','afterValue'],'order'=>'ts DESC, id DESC']));
    }

    private function transactions(PDO $pdo): array
    {
        $visibleTransactions = WorkspaceRead::table('transactions')->select('transactions.uuid');
        $lines = WorkspaceRead::table('transaction_lines')->whereIn('transaction_uuid', $visibleTransactions)
            ->orderBy('id')->get()->groupBy('transaction_uuid');

        // UUIDs are random. The first sale-line ID records checkout insertion order,
        // including payments created within the same second, without renumbering sales.
        // Reuse the already-loaded lines instead of running a correlated MIN query
        // for every transaction just to establish checkout order.
        // Voids and exchanges are both stored as Closed; the approval tells them apart.
        $approvals = WorkspaceRead::table('transaction_approvals')->whereIn('action', ['void', 'exchange'])->pluck('action', 'transaction_uuid');

        // Why a refund was made (Damaged, Expired, ...); the latest refund wins when there are several.
        $refundReasons = WorkspaceRead::table('transaction_approvals')->where('action', 'refund')->orderBy('id')->pluck('reason', 'transaction_uuid');

        $numbers = \App\Services\TransactionNumber::map(WorkspaceRead::table('transactions')->pluck('uuid'));

        return WorkspaceRead::table('transactions')->get()->sort(function ($a, $b) use ($lines) {
            return strcmp((string) $b->date, (string) $a->date)
                ?: (($lines->get($b->uuid)?->first()?->id ?? 0) <=> ($lines->get($a->uuid)?->first()?->id ?? 0))
                ?: strcmp($a->uuid, $b->uuid);
        })->values()->map(function ($record) use ($lines, $approvals, $numbers, $refundReasons) {
                $row = (array) $record;
                $row = $this->numericRow($row, ['total', 'subtotal', 'promotionDiscount', 'customerDiscount', 'overrideDiscount', 'discountAmount', 'refundedAmount', 'tendered', 'paid', 'changeAmount']);
                $row['change'] = $row['changeAmount'];
                $row['transactionNumber'] = $numbers[$record->uuid] ?? null;
                $row['refundReason'] = $refundReasons[$record->uuid] ?? null;
                $row['closedAs'] = $record->status === 'Closed' ? (['void' => 'Voided', 'exchange' => 'Exchanged'][$approvals[$record->uuid] ?? ''] ?? null) : null;
                $row['lines'] = ($lines->get($record->uuid) ?? collect())->map(fn ($line) => $this->numericRow((array) $line, ['productId', 'qty', 'unitPrice', 'promotionDiscount', 'customerDiscount', 'overrideDiscount', 'discountAmount', 'lineTotal', 'refundedQty', 'refundedAmount']))->all();

                return $row;
            })->all();
    }

    private function batchRecall(PDO $pdo): array
    {
        $rows = $this->rows($pdo, ['table'=>'batch_recall_affected','columns'=>['batch','lot','product','location','qty','note'],'order'=>'id']);
        $recall = ['batch' => '', 'lot' => '', 'product' => '', 'affected' => []];

        if (! $rows) {
            return $recall;
        }

        $recall['batch'] = $rows[0]['batch'];
        $recall['lot'] = $rows[0]['lot'];
        $recall['product'] = $rows[0]['product'];

        foreach ($rows as $row) {
            $recall['affected'][] = [
                'location' => $row['location'],
                'qty' => (int) $row['qty'],
                'note' => $row['note'],
            ];
        }

        return $recall;
    }
}
