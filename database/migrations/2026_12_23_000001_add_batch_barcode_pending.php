<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // A delivery whose units still need their own barcodes is held back from sale, receipt by receipt.
    public function up(): void
    {
        if (! Schema::hasColumn('inventory_batches', 'barcodePending')) {
            Schema::table('inventory_batches', function (Blueprint $table) {
                $table->boolean('barcodePending')->default(false);
            });
        }
        // Deliveries of items that are still waiting for their first barcodes stay held back.
        DB::table('inventory_batches')->where('source', 'purchase_receiving')->whereNotNull('receiptId')
            ->whereIn('productId', DB::table('products')->where('barcodeStatus', 'Pending receiving')->select('id'))
            ->update(['barcodePending' => true]);
    }

    public function down(): void
    {
        if (! Schema::hasColumn('inventory_batches', 'barcodePending')) return;
        Schema::table('inventory_batches', fn (Blueprint $table) => $table->dropColumn('barcodePending'));
    }
};
