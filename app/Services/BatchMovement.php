<?php

namespace App\Services;

/** Where each batch's stock went, totalled by kind of movement rather than listed per transaction. */
class BatchMovement
{
    private const GROUPS = [
        'sold' => ['checkout', 'payment_reservation', 'exchange_replacement'],
        'writtenOff' => ['write-off'],
        'disposed' => ['disposal'],
        'supplierReturned' => ['supplier return'],
        'transferred' => ['transfer'],
    ];

    public static function forBatches($batchIds): array
    {
        $summary = [];
        foreach (WorkspaceRead::table('inventory_allocations')->whereIn('batchId', collect($batchIds)->all())->get(['batchId', 'referenceType', 'quantity', 'returnedQuantity']) as $row) {
            $key = 'other';
            foreach (self::GROUPS as $group => $types) if (in_array($row->referenceType, $types, true)) $key = $group;
            $entry = &$summary[$row->batchId];
            $entry[$key] = ($entry[$key] ?? 0) + (int) $row->quantity;
            $entry['returnedToStock'] = ($entry['returnedToStock'] ?? 0) + (int) $row->returnedQuantity;
            unset($entry);
        }

        return $summary;
    }

    public static function attach($batches)
    {
        $totals = self::forBatches($batches->pluck('id'));
        foreach ($batches as $batch) {
            $mine = $totals[$batch->id] ?? [];
            $batch->movement = [
                'received' => (int) $batch->quantityReceived, 'sold' => $mine['sold'] ?? 0, 'returnedToStock' => $mine['returnedToStock'] ?? 0,
                'writtenOff' => $mine['writtenOff'] ?? 0, 'disposed' => $mine['disposed'] ?? 0, 'supplierReturned' => $mine['supplierReturned'] ?? 0,
                'transferred' => $mine['transferred'] ?? 0, 'other' => $mine['other'] ?? 0, 'onHand' => (int) $batch->quantityRemaining,
            ];
        }

        return $batches;
    }
}
