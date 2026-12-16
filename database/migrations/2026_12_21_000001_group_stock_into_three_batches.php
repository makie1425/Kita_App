<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // One-time data change: undo the earlier per-product split, then create 3 batches that each hold
    // 14 products and 108 units. Units move out of existing stock, so no product's total changes.
    private const BATCHES = 3;
    private const PRODUCTS = 14;
    private const UNITS = 108;

    public function up(): void
    {
        if (! Schema::hasColumn('inventory_batches', 'sellingPrice')) return;
        DB::transaction(function () {
            $this->mergeEarlierSplit();
            foreach (DB::table('inventory_batches')->distinct()->pluck('workspace_id') as $workspace) $this->group($workspace);
        });
    }

    private function mergeEarlierSplit(): void
    {
        foreach (DB::table('inventory_batches')->where('source', 'demo_split')->orderBy('id')->get() as $split) {
            $original = DB::table('inventory_batches')->where('productId', $split->productId)->where('source', '!=', 'demo_split')->orderBy('id')->first();
            // A batch that already has sales against it must stay; it only loses its DEMO name.
            if (! $original || DB::table('inventory_allocations')->where('batchId', $split->id)->exists()) {
                DB::table('inventory_batches')->where('id', $split->id)->update(['batchNumber' => null, 'source' => 'stock_split']);
                continue;
            }
            DB::table('inventory_batches')->where('id', $original->id)->update([
                'quantityReceived' => $original->quantityReceived + $split->quantityReceived,
                'quantityRemaining' => $original->quantityRemaining + $split->quantityRemaining,
            ]);
            DB::table('inventory_batches')->where('id', $split->id)->delete();
        }
    }

    private function group(mixed $workspace): void
    {
        $scope = fn () => DB::table('inventory_batches')->where('workspace_id', $workspace);
        if ($scope()->where('source', 'batch_group')->exists()) return;
        $number = 0;
        for ($i = 0; $i < self::BATCHES; $i++) {
            // 108 units over 14 products: 10 products get 8 and 4 get 7.
            $sizes = array_map(fn ($k) => intdiv(self::UNITS, self::PRODUCTS) + ($k < self::UNITS % self::PRODUCTS ? 1 : 0), range(0, self::PRODUCTS - 1));
            // Prefer the products with the most spare stock, which also spreads the batches over different products.
            $sources = $scope()->where('quantityRemaining', '>', max($sizes))->where('recalled', false)
                ->where('source', '!=', 'batch_group')
                ->where(fn ($q) => $q->whereNull('expiryDate')->orWhere('expiryDate', '>', now()->toDateString()))
                ->orderByDesc('quantityRemaining')->orderBy('id')->get()->unique('productId')->take(self::PRODUCTS)->values();
            if ($sources->count() < self::PRODUCTS) return;
            do { $name = 'BATCH-'.str_pad((string) ++$number, 3, '0', STR_PAD_LEFT); } while ($scope()->where('batchNumber', $name)->exists());
            foreach ($sources as $index => $source) {
                $quantity = $sizes[$index];
                DB::table('inventory_batches')->where('id', $source->id)->update([
                    'quantityReceived' => max(0, $source->quantityReceived - $quantity),
                    'quantityRemaining' => $source->quantityRemaining - $quantity,
                ]);
                $copy = (array) $source;
                unset($copy['id']);
                DB::table('inventory_batches')->insert(array_replace($copy, [
                    'quantityReceived' => $quantity, 'quantityRemaining' => $quantity,
                    'batchNumber' => $name, 'source' => 'batch_group', 'created_at' => now(),
                ]));
            }
        }
    }

    // Units may already have been sold from the new batches, so there is nothing safe to undo.
    public function down(): void
    {
    }
};
