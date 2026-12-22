<?php

namespace App\Services;

use Illuminate\Support\Facades\Schema;

/**
 * Selling prices live on batches. Stock is sold first-in-first-out, so the price on sale is the price of the
 * oldest sellable batch, and it holds for as many units as the consecutive batches with that same price have left.
 */
class BatchPricing
{
    /** @param array<int,array> $products product rows (arrays) with id and price. @return array<int,array{price:float,run:int,batchPriced:bool}> */
    public static function fronts(array $products): array
    {
        if (! $products || ! Schema::hasColumn('inventory_batches', 'sellingPrice')) return [];
        $prices = array_column($products, 'price', 'id');
        $today = now()->toDateString();
        $batches = WorkspaceRead::table('inventory_batches')->whereIn('productId', array_keys($prices))
            ->where('quantityRemaining', '>', 0)->where('recalled', false)->where('barcodePending', false)
            ->where(fn ($q) => $q->whereNull('expiryDate')->orWhere('expiryDate', '>', $today))
            // Same order checkout consumes stock in.
            ->orderByRaw('CASE WHEN expiryDate IS NULL THEN 1 ELSE 0 END')->orderBy('expiryDate')->orderBy('receivedDate')->orderBy('id')
            ->get(['productId', 'quantityRemaining', 'sellingPrice'])->groupBy('productId');
        $fronts = [];
        foreach ($batches as $productId => $queue) {
            $price = fn ($batch) => $batch->sellingPrice !== null ? (float) $batch->sellingPrice : (float) $prices[$productId];
            $front = $price($queue->first());
            $run = 0;
            foreach ($queue as $batch) {
                if (abs($price($batch) - $front) > 0.004) break;
                $run += (int) $batch->quantityRemaining;
            }
            $fronts[(int) $productId] = ['price' => $front, 'run' => $run, 'batchPriced' => $queue->contains(fn ($b) => $b->sellingPrice !== null)];
        }

        return $fronts;
    }
}
