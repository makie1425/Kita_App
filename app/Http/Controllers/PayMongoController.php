<?php

namespace App\Http\Controllers;

use App\Services\SaleCheckout;
use App\Services\CashierShift;
use App\Services\StockMovement;
use App\Services\WorkspaceRead;
use App\Services\WorkspaceWrite;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class PayMongoController extends Controller
{
    public function createCheckout(Request $request): JsonResponse
    {
        WorkspaceWrite::requireId();
        $data = $request->validate(SaleCheckout::rules('stockItems') + ['provider' => ['required', 'in:QR Ph']]);
        $transaction = DB::transaction(function () use ($request, $data) {
            CashierShift::requireActive($request);
            $sale = SaleCheckout::prepare($request, $data, 'stockItems');
            if ($sale['total'] <= 0) {
                throw ValidationException::withMessages(['total' => 'Wallet payment amount must be greater than zero.']);
            }
            abort_unless(config('services.paymongo.secret'), 503, 'PayMongo is not configured.');
            abort_unless(config('services.paymongo.webhook_secret'), 503, 'Payment verification is not configured.');

            return SaleCheckout::save($request, $data, $sale, 'Pending Payment', $data['provider']);
        }, 3);
        try {
            $response = $this->client()->post('https://api.paymongo.com/v2/checkout_sessions', ['data' => ['attributes' => [
                'reference_number' => $data['uuid'],
                'line_items' => [['currency' => 'PHP', 'amount' => SaleCheckout::cents($transaction['total']), 'name' => 'KITA purchase', 'quantity' => 1]],
                'payment_method_types' => ['qrph'],
                'description' => 'KITA checkout '.$data['uuid'], 'send_email_receipt' => false, 'show_description' => false, 'show_line_items' => true,
                'success_url' => url('/payment/success?uuid='.urlencode($data['uuid'])),
                'cancel_url' => url('/payment/cancelled?uuid='.urlencode($data['uuid'])), 'metadata' => ['transaction_uuid' => $data['uuid']],
            ]]]);
        } catch (ConnectionException $exception) {
            // The checkout URL never reached anyone, so a session created remotely cannot be paid.
            return $this->abandon($data['uuid'], $request, 'PayMongo could not be reached.');
        }
        if ($response->clientError()) {
            $reason = $this->rejectionReason($response);
            Log::error('PayMongo rejected a checkout request.', ['uuid' => $data['uuid'], 'status' => $response->status(), 'reason' => $reason]);

            return $this->abandon($data['uuid'], $request, 'PayMongo rejected the checkout request: '.$reason);
        }
        $session = $response->json('data');
        if ($response->failed() || ! is_array($session) || ! preg_match('/^cs_[A-Za-z0-9]+$/', $session['id'] ?? '') || empty($session['attributes']['checkout_url'])) {
            return $this->abandon($data['uuid'], $request, 'PayMongo did not return a usable checkout session.');
        }
        DB::transaction(function () use ($data, $session) {
            $record = WorkspaceRead::table('transactions')->where('uuid', $data['uuid'])->lockForUpdate()->first();
            abort_unless($record, 404);
            if ($record->referenceNo && $record->referenceNo !== $session['id']) {
                abort(409, 'Payment session does not match.');
            }
            WorkspaceRead::table('transactions')->where('uuid', $data['uuid'])->update(['referenceNo' => $session['id'], 'checkoutUrl' => $session['attributes']['checkout_url']]);
        });

        return response()->json(['checkoutUrl' => $session['attributes']['checkout_url'], 'sessionId' => $session['id'], 'uuid' => $data['uuid']]);
    }

    /** Asks PayMongo about a pending sale, so a lost webhook does not leave a paid sale pending. */
    public function verifyCheckout(Request $request, string $uuid): JsonResponse
    {
        $transaction = $this->ownTransaction($request, $uuid);
        if ($transaction->status !== 'Pending Payment' || ! $transaction->referenceNo || ! config('services.paymongo.secret')) {
            return response()->json(['status' => $transaction->status]);
        }
        try {
            $response = $this->client()->get('https://api.paymongo.com/v1/checkout_sessions/'.$transaction->referenceNo);
        } catch (ConnectionException $exception) {
            abort(502, 'Payment verification is temporarily unavailable.');
        }
        abort_unless($response->successful() && $response->json('data.id') === $transaction->referenceNo, 502, 'Payment verification failed.');
        $attributes = $response->json('data.attributes', []);
        if (! $this->paidPayment($attributes)) {
            return response()->json(['status' => $transaction->status]);
        }
        $this->confirmPaid($uuid, $transaction->referenceNo, $attributes);

        return response()->json(['status' => 'Paid']);
    }

    public function cancelCheckout(Request $request, string $uuid): JsonResponse
    {
        $transaction = $this->ownTransaction($request, $uuid);
        if ($transaction->status === 'Cancelled') {
            return response()->json(['message' => 'Payment cancelled. Stock has been released.']);
        }
        abort_unless($transaction->status === 'Pending Payment', 409, 'This transaction is no longer pending.');
        if (! $transaction->referenceNo) {
            // No saved session means no checkout URL was delivered. Wait out a request still in flight.
            $reservedAt = DB::table('audit_logs')->where('record', $uuid)->where('action', 'Payment reserved')->value('ts');
            abort_if($reservedAt && now()->parse($reservedAt)->gt(now()->subMinutes(2)), 409, 'This payment is still being created. Try again in two minutes.');
            $this->release($uuid, $request, 'Cancelled');

            return response()->json(['message' => 'Payment cancelled. Stock has been released.']);
        }
        abort_unless(config('services.paymongo.secret'), 409, 'The payment session must be reconciled before stock can be released.');
        try {
            $response = $this->client()->post('https://api.paymongo.com/v1/checkout_sessions/'.$transaction->referenceNo.'/expire');
            $verified = $this->client()->get('https://api.paymongo.com/v1/checkout_sessions/'.$transaction->referenceNo);
        } catch (ConnectionException $exception) {
            abort(502, 'Payment cancellation could not be confirmed. Stock remains reserved.');
        }
        $attributes = $verified->json('data.attributes', []);
        if ($verified->successful() && $verified->json('data.id') === $transaction->referenceNo && $this->paidPayment($attributes)) {
            $this->confirmPaid($uuid, $transaction->referenceNo, $attributes);

            return response()->json(['message' => 'This sale was already paid, so it was marked Paid instead of cancelled.']);
        }
        abort_unless($verified->successful() && $verified->json('data.id') === $transaction->referenceNo
            && ($attributes['status'] ?? '') === 'expired' && empty($attributes['payments'])
            && ! in_array(data_get($attributes, 'payment_intent.attributes.status'), ['succeeded', 'processing']), 409,
            'The payment session is not confirmed expired and unpaid. Stock remains reserved.');
        $this->release($uuid, $request, 'Cancelled');

        return response()->json(['message' => 'Payment cancelled. Stock has been released.']);
    }

    public function webhook(Request $request): JsonResponse
    {
        $secret = config('services.paymongo.webhook_secret');
        abort_unless($secret && config('services.paymongo.secret'), 503, 'Payment verification is not configured.');
        $parts = [];
        foreach (explode(',', $request->header('Paymongo-Signature', '')) as $part) {
            $pair = explode('=', trim($part), 2);
            if (count($pair) === 2) {
                $parts[$pair[0]] = $pair[1];
            }
        }
        $live = str_starts_with(config('services.paymongo.secret'), 'sk_live_');
        $signature = $parts[$live ? 'li' : 'te'] ?? '';
        $timestamp = $parts['t'] ?? '';
        abort_unless(ctype_digit($timestamp) && abs(time() - (int) $timestamp) <= 300
            && hash_equals(hash_hmac('sha256', $timestamp.'.'.$request->getContent(), $secret), $signature), 401, 'Invalid payment signature.');
        if ($request->input('data.attributes.type', $request->input('data.type')) !== 'checkout_session.payment.paid') {
            return response()->json(['received' => true]);
        }
        $session = $request->input('data.attributes.data', $request->input('data.data', []));
        $uuid = data_get($session, 'attributes.metadata.transaction_uuid');
        abort_unless(is_string($uuid) && preg_match('/^cs_[A-Za-z0-9]+$/', $session['id'] ?? ''), 422, 'Payment event is incomplete.');
        // Retrieve the provider's canonical session; never accept client redirects as proof of payment.
        try {
            $response = $this->client()->get('https://api.paymongo.com/v1/checkout_sessions/'.$session['id']);
        } catch (ConnectionException $exception) {
            abort(502, 'Payment verification is temporarily unavailable.');
        }
        abort_unless($response->successful() && $response->json('data.id') === $session['id'], 502, 'Payment verification failed.');
        return $this->confirmPaid($uuid, $session['id'], $response->json('data.attributes', []));
    }

    private function paidPayment(array $attributes): ?array
    {
        return collect($attributes['payments'] ?? [])->first(fn ($payment) => data_get($payment, 'attributes.status') === 'paid');
    }

    /** Marks a pending sale Paid from PayMongo's own copy of the session, never from a browser redirect. */
    private function confirmPaid(string $uuid, string $sessionId, array $attributes): JsonResponse
    {
        $live = str_starts_with(config('services.paymongo.secret'), 'sk_live_');
        abort_unless(data_get($attributes, 'metadata.transaction_uuid') === $uuid && ($attributes['livemode'] ?? null) === $live, 422, 'Payment identity does not match.');
        $payment = $this->paidPayment($attributes);
        abort_unless($payment && is_string($payment['id'] ?? null) && preg_match('/^pay_[A-Za-z0-9]+$/', $payment['id'])
            && data_get($payment, 'attributes.currency') === 'PHP', 422, 'Payment has not been confirmed.');

        return DB::transaction(function () use ($uuid, $sessionId, $payment) {
            $transaction = DB::table('transactions')->where('uuid', $uuid)->lockForUpdate()->first();
            abort_unless($transaction, 404, 'Transaction not found.');
            abort_if(config('workspaces.enabled') && ! $transaction->workspace_id, 409, 'Payment ownership requires reconciliation.');
            abort_unless($transaction->paymentMode !== 'Cash' && (! $transaction->referenceNo || $transaction->referenceNo === $sessionId)
                && SaleCheckout::cents($transaction->total) === data_get($payment, 'attributes.amount'), 422, 'Payment amount or session does not match.');
            if ($transaction->paymentReference === $payment['id']) {
                return response()->json(['received' => true]);
            }
            abort_unless($transaction->status === 'Pending Payment', 409, 'This payment requires reconciliation.');
            // A batch may have expired or been recalled after the wallet reserved it.
            $productIds = DB::table('transaction_lines')->where('transaction_uuid', $uuid)
                ->when(config('workspaces.enabled'), fn ($query) => $query->where('workspace_id', $transaction->workspace_id))
                ->orderBy('productId')->pluck('productId');
            $products = DB::table('products')->whereIn('id', $productIds)
                ->when(config('workspaces.enabled'), fn ($query) => $query->where('workspace_id', $transaction->workspace_id))
                ->orderBy('id')->lockForUpdate()->get();
            foreach ($products as $product) {
                abort_unless($product->status === 'Active' && $product->archivedAt === null
                    && DB::table('categories')->where('name', $product->category)
                        ->when(config('workspaces.enabled'), fn ($query) => $query->where('workspace_id', $transaction->workspace_id))
                        ->where('status', 'Active')->whereNull('archivedAt')->exists(), 409, 'Reserved product is no longer eligible. Payment requires reconciliation; do not release goods.');
            }
            $batches = DB::table('inventory_allocations as a')->join('inventory_batches as b', 'b.id', '=', 'a.batchId')
                ->join('products as p', 'p.id', '=', 'b.productId')
                ->where('a.referenceId', $uuid)->where('a.referenceType', 'payment_reservation')
                ->when(config('workspaces.enabled'), fn ($query) => $query->where('p.workspace_id', $transaction->workspace_id)
                    ->where('a.workspace_id', $transaction->workspace_id)->where('b.workspace_id', $transaction->workspace_id))
                ->lockForUpdate()->get(['b.recalled', 'b.expiryDate']);
            abort_if($products->count() !== $productIds->count() || $batches->isEmpty()
                || $batches->contains(fn ($b) => $b->recalled || ($b->expiryDate && $b->expiryDate <= now()->toDateString())), 409,
                'Reserved stock expired or was recalled. Payment requires reconciliation; do not release goods.');
            DB::table('transactions')->where('uuid', $uuid)
                ->when(config('workspaces.enabled'), fn ($query) => $query->where('workspace_id', $transaction->workspace_id))
                ->update(['status' => 'Paid', 'paid' => $transaction->total,
                'referenceNo' => $sessionId, 'paymentReference' => $payment['id']]);
            SaleCheckout::recordSales($uuid, config('workspaces.enabled') ? (int) $transaction->workspace_id : null);
            SaleCheckout::audit('PayMongo', 'Payment confirmed', $uuid, 'Pending Payment', 'Paid');

            return response()->json(['received' => true]);
        }, 3);
    }

    private function ownTransaction(Request $request, string $uuid): object
    {
        $transaction = WorkspaceRead::table('transactions')->where('uuid', $uuid)->first();
        abort_unless($transaction, 404, 'Transaction not found.');
        if (! config('workspaces.enabled')) {
            abort_unless($request->user() && ($request->user()->normalizedRole() === 'super_admin'
                || ((int) $transaction->cashierId === (int) $request->user()->id && $transaction->cashierRole === $request->user()->role)), 403);
        }

        return $transaction;
    }

    private function abandon(string $uuid, Request $request, string $reason): JsonResponse
    {
        $this->release($uuid, $request, 'Payment Failed');

        return response()->json(['message' => $reason.' Stock has been released.', 'retryable' => true], 502);
    }

    /** PayMongo's own explanation, safe to show at the counter: API keys are masked and the length is capped. */
    private function rejectionReason(Response $response): string
    {
        $reason = collect($response->json('errors'))
            ->map(fn ($error) => data_get($error, 'detail') ?: data_get($error, 'code'))
            ->filter(fn ($text) => is_string($text) && trim($text) !== '')
            ->implode(' ');
        $reason = preg_replace('/\b(sk|pk|whsk)_[A-Za-z0-9_*]+/', '[key hidden]', $reason);

        return rtrim(Str::limit($reason !== '' ? $reason : 'HTTP '.$response->status().' with no reason given', 250), '. ').'.';
    }

    private function client(): PendingRequest
    {
        return Http::withBasicAuth(config('services.paymongo.secret'), '')->acceptJson()->timeout(20);
    }

    private function release(string $uuid, Request $request, string $status): void
    {
        DB::transaction(function () use ($uuid, $request, $status) {
            $transaction = WorkspaceRead::table('transactions')->where('uuid', $uuid)->lockForUpdate()->first();
            abort_unless($transaction && $transaction->status === 'Pending Payment', 409, 'Payment is no longer pending.');
            foreach (WorkspaceRead::table('transaction_lines')->where('transaction_uuid', $uuid)->orderBy('productId')->get() as $line) {
                $product = WorkspaceRead::table('products')->where('id', $line->productId)->lockForUpdate()->first();
                abort_unless($product && $product->stock + $line->qty <= 2147483647, 409, 'Stock release requires reconciliation.');
                WorkspaceRead::table('products')->where('id', $line->productId)->increment('stock', $line->qty);
                StockMovement::record($line->productId, $product->stock, $product->stock + $line->qty, 'payment_release', $uuid, $request->user());
            }
            WorkspaceRead::table('product_unit_barcodes')->where('transaction_uuid', $uuid)->where('status', 'Sold')->update(['status' => 'In Stock', 'transaction_uuid' => null]);
            WorkspaceRead::table('transactions')->where('uuid', $uuid)->update(['status' => $status]);
            SaleCheckout::audit($request->user()->name, 'Payment reservation released', $uuid, 'Pending Payment', $status);
        }, 3);
    }
}
