<?php

namespace App\Http\Controllers;

use App\Services\InventoryRules;
use App\Services\WorkspaceRead;
use Illuminate\Http\Request;

/**
 * Follows the stock a supplier delivered: how much was received, sold, voided,
 * returned by customers, written off and is still on hand, per order and per product.
 */
class SupplierMovementController extends Controller
{
    private const SOLD_REFERENCES = ['checkout', 'exchange_replacement'];

    private const WRITE_OFF_TYPES = ['Write-off', 'Disposal'];

    public function __invoke(Request $request, int $id)
    {
        InventoryRules::authorize($request, ['manager', 'admin']);
        $range = $request->validate(['from' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:today'], 'to' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:today', ...($request->filled('from') ? ['after_or_equal:from'] : [])]]);
        abort_unless(WorkspaceRead::table('suppliers')->where('id', $id)->exists(), 404, 'Supplier was not found.');

        $batches = WorkspaceRead::table('inventory_batches as b')
            ->leftJoinSub(WorkspaceRead::table('receiving_records'), 'r', 'r.id', '=', 'b.receiptId')
            ->where('b.supplierId', $id)
            ->when(! empty($range['from']), fn ($q) => $q->where('b.receivedDate', '>=', $range['from']))
            ->when(! empty($range['to']), fn ($q) => $q->where('b.receivedDate', '<=', $range['to']))
            ->get(['b.id', 'b.productId', 'b.quantityReceived', 'b.quantityRemaining', 'b.receivedDate', 'r.poId'])->keyBy('id');

        $perBatch = $batches->map(fn () => ['sold' => 0, 'voided' => 0, 'returned' => 0, 'writtenOff' => 0, 'toSupplier' => 0, 'reasons' => []])->all();
        if ($batches->isNotEmpty()) {
            $ids = $batches->keys()->all();
            $allocations = WorkspaceRead::table('inventory_allocations')->whereIn('batchId', $ids)->whereIn('referenceType', self::SOLD_REFERENCES)->get(['batchId', 'referenceId', 'quantity', 'returnedQuantity']);
            $voided = WorkspaceRead::table('transaction_approvals')->where('action', 'void')->whereIn('transaction_uuid', $allocations->pluck('referenceId')->unique()->all())->pluck('transaction_uuid')->flip();
            foreach ($allocations as $row) {
                $perBatch[$row->batchId]['sold'] += (int) $row->quantity;
                $key = isset($voided[$row->referenceId]) ? 'voided' : 'returned';
                $perBatch[$row->batchId][$key] += (int) $row->returnedQuantity;
            }
            foreach (WorkspaceRead::table('inventory_events')->whereIn('batchId', $ids)->whereIn('type', [...self::WRITE_OFF_TYPES, 'Supplier return'])->get(['batchId', 'type', 'quantity', 'reason']) as $event) {
                if ($event->type === 'Supplier return') {
                    $perBatch[$event->batchId]['toSupplier'] += (int) $event->quantity;
                    continue;
                }
                $perBatch[$event->batchId]['writtenOff'] += (int) $event->quantity;
                $perBatch[$event->batchId]['reasons'][trim((string) $event->reason)] = true;
            }
        }

        $blank = fn () => ['received' => 0, 'sold' => 0, 'voided' => 0, 'returned' => 0, 'writtenOff' => 0, 'toSupplier' => 0, 'remaining' => 0];
        $add = function (array &$total, $batch, array $move) {
            $total['received'] += (int) $batch->quantityReceived;
            $total['remaining'] += (int) $batch->quantityRemaining;
            foreach (['sold', 'voided', 'returned', 'writtenOff', 'toSupplier'] as $field) $total[$field] += $move[$field];
        };
        $summary = $blank();
        $orders = [];
        $products = [];
        foreach ($batches as $batch) {
            $move = $perBatch[$batch->id];
            $po = $batch->poId ?: null;
            $add($summary, $batch, $move);
            $orders[$po] ??= ['poId' => $po, 'firstReceived' => $batch->receivedDate, 'totals' => $blank(), 'products' => []];
            $orders[$po]['firstReceived'] = min($orders[$po]['firstReceived'], $batch->receivedDate);
            $add($orders[$po]['totals'], $batch, $move);
            $orders[$po]['products'][$batch->productId] ??= ['productId' => (int) $batch->productId, 'totals' => $blank(), 'reasons' => []];
            $add($orders[$po]['products'][$batch->productId]['totals'], $batch, $move);
            $products[$batch->productId] ??= ['productId' => (int) $batch->productId, 'totals' => $blank(), 'reasons' => []];
            $add($products[$batch->productId]['totals'], $batch, $move);
            foreach (array_keys($move['reasons']) as $reason) {
                $orders[$po]['products'][$batch->productId]['reasons'][$reason] = true;
                $products[$batch->productId]['reasons'][$reason] = true;
            }
        }
        $tidy = fn (array $row) => ['reasons' => array_keys($row['reasons'] ?? [])] + $row;

        return response()->json([
            'summary' => $summary,
            'orders' => collect($orders)->sortByDesc('firstReceived')->values()->map(fn ($o) => ['products' => collect($o['products'])->map($tidy)->values()->all()] + $o)->all(),
            'products' => collect($products)->map($tidy)->values()->all(),
        ]);
    }
}
