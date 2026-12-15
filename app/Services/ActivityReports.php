<?php

namespace App\Services;

use Carbon\CarbonImmutable;
use Illuminate\Http\Request;

/** Payment, write-off, disposal, void and exchange listings for the Reports module. */
class ActivityReports
{
    public const TYPES = ['payments', 'write_offs', 'disposals', 'voided_sales', 'exchanged_sales'];

    public static function data(Request $request): array
    {
        $type = $request->input('type');
        $from = $request->input('from');
        $to = $request->input('to');
        $between = function ($query, string $column) use ($from, $to) {
            if ($from) $query->where($column, '>=', $from);
            if ($to) $query->where($column, '<', CarbonImmutable::parse($to)->addDay()->toDateString());

            return $query;
        };
        $titles = ['payments' => 'Payment Transactions', 'write_offs' => 'Stock Write-offs', 'disposals' => 'Stock Disposals', 'voided_sales' => 'Voided Sales', 'exchanged_sales' => 'Exchanged Sales'];
        $title = $titles[$type];
        $labels = ['Type' => $title];
        foreach (['from' => 'From', 'to' => 'To'] as $key => $label) if ($request->filled($key)) $labels[$label] = $request->input($key);
        $moneyKeys = [];
        $summary = [];

        if ($type === 'payments') {
            $query = $between(WorkspaceRead::table('transactions'), 'date')->whereNotIn('status', ['Cancelled', 'Payment Failed', 'Pending Payment']);
            if ($request->filled('paymentMode')) { $query->where('paymentMode', $request->input('paymentMode')); $labels['Payment mode'] = $request->input('paymentMode'); }
            $transactions = $query->orderByDesc('date')->get();
            $closed = WorkspaceRead::table('transaction_approvals')->whereIn('action', ['void', 'exchange'])->pluck('action', 'transaction_uuid');
            $numbers = TransactionNumber::map($transactions->pluck('uuid'));
            $rows = $transactions->map(fn ($t) => (object) [
                'reference' => $numbers[$t->uuid] ?? $t->uuid, 'date' => $t->date, 'cashier' => $t->cashier, 'mode' => $t->paymentMode ?: 'Cash',
                'paymentReference' => $t->referenceNo ?: ($t->paymentReference ?: '-'), 'total' => (float) $t->total, 'received' => $t->paymentMode === 'Cash' || ! $t->paymentMode ? (float) $t->tendered : (float) $t->paid,
                'change' => (float) $t->changeAmount, 'status' => $t->status === 'Closed' ? (['void' => 'Voided', 'exchange' => 'Exchanged'][$closed[$t->uuid] ?? ''] ?? 'Closed') : ($t->status === 'Unused' ? 'Completed' : $t->status),
            ])->values();
            $columns = ['Transaction No.' => 'reference', 'Date' => 'date', 'Cashier' => 'cashier', 'Payment Mode' => 'mode', 'Payment Reference' => 'paymentReference', 'Total (₱)' => 'total', 'Amount Received (₱)' => 'received', 'Change (₱)' => 'change', 'Status' => 'status'];
            $moneyKeys = ['total', 'received', 'change'];
            $kept = $rows->reject(fn ($r) => in_array($r->status, ['Voided', 'Exchanged'], true));
            $summary = ['Transactions' => number_format($rows->count()), 'Cash (₱)' => number_format($kept->where('mode', 'Cash')->sum('total'), 2), 'QR Ph (₱)' => number_format($kept->where('mode', 'QR Ph')->sum('total'), 2), 'Total collected (₱)' => number_format($kept->sum('total'), 2)];
            $note = 'Paid transactions by payment mode. Cancelled, failed and unpaid payments are excluded. Totals above leave out voided and exchanged sales, which are listed with their status.';
        } elseif (in_array($type, ['write_offs', 'disposals'])) {
            $query = $between(WorkspaceRead::table('inventory_events as e'), 'e.created_at')->where('e.type', $type === 'write_offs' ? 'Write-off' : 'Disposal')
                ->leftJoin('inventory_batches as b', 'b.id', '=', 'e.batchId')->leftJoin('products as p', 'p.id', '=', 'e.productId');
            $rows = $query->orderByDesc('e.created_at')->orderByDesc('e.id')->get(['e.id', 'e.created_at as date', 'p.name as product', 'b.batchNumber as batch', 'e.quantity', 'b.unitCost', 'e.reason', 'e.actor'])
                ->map(fn ($e) => (object) ['reference' => 'INV-'.$e->id, 'date' => $e->date, 'product' => $e->product ?: 'Unknown product', 'batch' => $e->batch ?: 'No batch label', 'quantity' => (int) $e->quantity,
                    'value' => $e->unitCost === null ? null : round($e->quantity * (float) $e->unitCost, 2), 'reason' => $e->reason, 'actor' => $e->actor])->values();
            $columns = ['Reference' => 'reference', 'Date' => 'date', 'Product Name' => 'product', 'Batch' => 'batch', 'Quantity' => 'quantity', 'Cost Value (₱)' => 'value', 'Reason' => 'reason', 'Recorded By' => 'actor'];
            $moneyKeys = ['value'];
            $summary = ['Records' => number_format($rows->count()), 'Units' => number_format($rows->sum('quantity')), 'Cost value (₱)' => number_format($rows->sum('value'), 2)];
            $note = 'Stock removed from inventory as a '.($type === 'write_offs' ? 'write-off' : 'disposal').', valued at the batch unit cost. A blank value means the batch cost is not recorded.';
        } else {
            $action = $type === 'voided_sales' ? 'void' : 'exchange';
            $approvals = $between(WorkspaceRead::table('transaction_approvals as a'), 'a.created_at')->where('a.action', $action)
                ->leftJoin('transactions as t', 't.uuid', '=', 'a.transaction_uuid')->leftJoin('users as m', 'm.id', '=', 'a.manager_id')->leftJoin('products as rp', 'rp.id', '=', 'a.replacement_product_id')
                ->orderByDesc('a.created_at')->orderByDesc('a.id')->get(['a.id', 'a.transaction_uuid', 'a.created_at as actedAt', 'a.reason', 't.date', 't.cashier', 't.total', 'm.name as approver', 'rp.name as replacement']);
            $numbers = TransactionNumber::map($approvals->pluck('transaction_uuid'));
            $replacements = $action === 'exchange' ? WorkspaceRead::table('transactions')->whereIn('exchangeOriginalUuid', $approvals->pluck('transaction_uuid'))->pluck('uuid', 'exchangeOriginalUuid') : collect();
            $replacementNumbers = TransactionNumber::map($replacements->values());
            $rows = $approvals->map(fn ($a) => (object) [
                'reference' => $numbers[$a->transaction_uuid] ?? $a->transaction_uuid, 'date' => $a->date, 'actedAt' => $a->actedAt, 'cashier' => $a->cashier, 'total' => (float) $a->total,
                'replacement' => $a->replacement ?: '-', 'replacementTransaction' => ($replacements[$a->transaction_uuid] ?? null) ? ($replacementNumbers[$replacements[$a->transaction_uuid]] ?? $replacements[$a->transaction_uuid]) : '-',
                'reason' => $a->reason, 'approver' => $a->approver ?: 'Not recorded',
            ])->values();
            $columns = ['Transaction No.' => 'reference', 'Sale Date' => 'date', ($action === 'void' ? 'Voided At' : 'Exchanged At') => 'actedAt', 'Cashier' => 'cashier', 'Sale Total (₱)' => 'total']
                + ($action === 'exchange' ? ['Replacement Item' => 'replacement', 'Replacement Transaction' => 'replacementTransaction'] : []) + ['Reason' => 'reason', 'Approved By' => 'approver'];
            $moneyKeys = ['total'];
            $summary = ['Records' => number_format($rows->count()), 'Sale value (₱)' => number_format($rows->sum('total'), 2)];
            $note = $action === 'void' ? 'Sales cancelled after payment with a manager PIN. Dates filter the day the void was approved.' : 'Sales exchanged for another item with a manager PIN. Dates filter the day the exchange was approved.';
        }

        return [
            'title' => $title, 'columns' => $columns, 'rows' => $rows, 'note' => $note, 'labels' => $labels, 'summary' => $summary,
            'moneyKeys' => $moneyKeys, 'numericKeys' => array_merge($moneyKeys, ['quantity']), 'preparedBy' => $request->user()->name,
            'generated' => now()->timezone('Asia/Manila')->format('Y-m-d H:i:s').' Asia/Manila',
        ];
    }
}
