<?php

namespace App\Http\Controllers;

use App\Services\InventoryRules;
use App\Services\WorkspaceRead;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Changes the selling price of one batch. Other batches of the same product keep their own price. */
class BatchPriceController extends Controller
{
    public function __invoke(Request $request, int $id): JsonResponse
    {
        InventoryRules::authorize($request);
        $data = $request->validate([
            'sellingPrice' => ['required', 'numeric', 'gt:0', 'max:9999999999.99', 'decimal:0,2'],
            'reason' => ['required', 'string', 'max:500'],
        ]);

        return DB::transaction(function () use ($request, $id, $data) {
            InventoryRules::lockActor($request);
            $batch = WorkspaceRead::table('inventory_batches')->where('id', $id)->lockForUpdate()->first();
            abort_unless($batch, 404, 'Batch not found.');
            abort_if($batch->quantityRemaining < 1, 422, 'This batch has no stock left.');
            $product = WorkspaceRead::table('products')->where('id', $batch->productId)->first();
            abort_unless($product, 404, 'Product not found.');
            // A batch without its own price is sold at the product price.
            $old = (float) ($batch->sellingPrice ?? $product->price);
            $new = round((float) $data['sellingPrice'], 2);
            abort_if(abs($old - $new) < 0.005, 422, 'The new price is the same as the current price.');

            WorkspaceRead::table('inventory_batches')->where('id', $id)->update(['sellingPrice' => $new]);
            $label = $batch->batchNumber ?: 'Batch #'.$batch->id;
            InventoryRules::audit($request->user()->name, 'Changed batch selling price', $product->name.' / '.$label,
                json_encode(['sellingPrice' => $old]), json_encode(['sellingPrice' => $new, 'reason' => $data['reason']]));

            return response()->json(['message' => 'Selling price updated for this batch only.', 'sellingPrice' => $new]);
        }, 3);
    }
}
