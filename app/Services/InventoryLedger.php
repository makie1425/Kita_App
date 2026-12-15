<?php

namespace App\Services;

class InventoryLedger
{
    public const TYPES = [
        'purchase_receiving'=>'Purchase receipt', 'checkout'=>'Sale',
        'payment_reservation'=>'Payment reservation', 'payment_release'=>'Reservation release',
        'refund'=>'Customer return', 'refund_write_off'=>'Returned goods written off', 'void'=>'Sale void / stock restored',
        'exchange'=>'Exchange return', 'exchange_replacement'=>'Exchange issue',
        'adjustment'=>'Stock adjustment', 'reconciliation'=>'Stock count adjustment',
        'write-off'=>'Write-off', 'disposal'=>'Disposal', 'transfer'=>'Transfer out', 'supplier return'=>'Return to supplier',
        'recall'=>'Batch recall', 'recall_release'=>'Recall released',
    ];

    public static function describe($rows)
    {
        // A refund that is not restocked leaves stock on hand unchanged (it left at the sale); show what was written off.
        $writtenOff = [];
        $refs = collect($rows)->where('referenceType', 'refund_write_off')->pluck('referenceId')->unique()->all();
        if ($refs) {
            foreach (WorkspaceRead::table('transaction_return_lines as rl')->join('transaction_lines as tl', 'tl.id', '=', 'rl.transaction_line_id')
                ->join('transaction_approvals as a', 'a.id', '=', 'rl.approval_id')->whereIn('tl.transaction_uuid', $refs)->where('rl.restocked', 0)
                ->get(['tl.transaction_uuid', 'tl.productId', 'rl.qty', 'a.reason']) as $line) {
                $writtenOff[$line->transaction_uuid.'|'.$line->productId][] = $line;
            }
        }
        foreach ($rows as $row) {
            $row->transactionType = self::TYPES[$row->referenceType] ?? ucwords(str_replace('_', ' ', $row->referenceType));
            $row->quantityIn = max(0, (int) $row->quantityChange);
            $row->quantityOut = max(0, -(int) $row->quantityChange);
            $row->balanceBasis = 'Unreserved book quantity';
            $row->remarks = match ($row->referenceType) {
                'refund_write_off'=>self::writeOffRemark($writtenOff[$row->referenceId.'|'.$row->productId] ?? []),
                'payment_reservation'=>'Reserved for pending payment; physical stock has not left.',
                'payment_release'=>'Reservation cancelled or expired; quantity is available again.',
                'recall', 'recall_release'=>'Availability changed; physical quantity is unchanged.',
                default => '',
            };
        }
        return $rows;
    }

    private static function writeOffRemark(array $lines): string
    {
        if (! $lines) return 'Returned goods written off; stock on hand is unchanged.';
        $qty = array_sum(array_map(fn ($l) => (int) $l->qty, $lines));
        $reasons = implode(', ', array_unique(array_map(fn ($l) => (string) $l->reason, $lines)));

        return $qty.' returned and written off ('.$reasons.'). Stock on hand is unchanged because the items left at the sale.';
    }
}
