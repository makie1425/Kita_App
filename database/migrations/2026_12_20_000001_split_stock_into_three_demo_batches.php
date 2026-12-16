<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // One-time demo data: each well-stocked product that has a single batch gets its stock split into 3 batches
    // (different received date, cost and selling price). Total stock is unchanged, and the original batch stays
    // the oldest, so sales history still points at it.
    public function up(): void
    {
        if (! Schema::hasColumn('inventory_batches', 'sellingPrice')) return;
        DB::transaction(function () {
            $productIds = DB::table('inventory_batches')->where('quantityRemaining', '>', 0)
                ->groupBy('productId')->havingRaw('COUNT(*) = 1')->pluck('productId');
            foreach ($productIds as $productId) {
                $product = DB::table('products')->where('id', $productId)->first();
                $batch = DB::table('inventory_batches')->where('productId', $productId)->where('quantityRemaining', '>', 0)->lockForUpdate()->first();
                if (! $product || ! $batch || $batch->recalled || $batch->quantityRemaining < 12
                    || ($product->barcodeStatus ?? null) === 'Pending receiving') continue;

                $share = intdiv((int) $batch->quantityRemaining, 3);
                $price = (float) $product->price;
                DB::table('inventory_batches')->where('id', $batch->id)->update([
                    'quantityReceived' => $batch->quantityReceived - 2 * $share,
                    'quantityRemaining' => $batch->quantityRemaining - 2 * $share,
                    'sellingPrice' => $batch->sellingPrice ?? ($price > 0 ? $price : null),
                ]);
                foreach ([1, 2] as $step) {
                    $copy = (array) $batch;
                    unset($copy['id']);
                    $date = \Illuminate\Support\Carbon::parse($batch->receivedDate)->addDays($step)->toDateString();
                    DB::table('inventory_batches')->insert(array_replace($copy, [
                        'quantityReceived' => $share, 'quantityRemaining' => $share,
                        'unitCost' => (float) $batch->unitCost + $step,
                        'sellingPrice' => $price > 0 ? (float) ($batch->sellingPrice ?? $price) + $step : null,
                        'receivedDate' => min($date, max(now()->toDateString(), substr((string) $batch->receivedDate, 0, 10))),
                        'receiptId' => null, 'physicalLotId' => null, 'source' => 'demo_split',
                        'batchNumber' => 'DEMO-'.$productId.'-'.($step + 1), 'created_at' => now(),
                    ]));
                }
            }
        });
    }

    // The split batches may already have been sold from, so there is nothing safe to undo.
    public function down(): void
    {
    }
};
