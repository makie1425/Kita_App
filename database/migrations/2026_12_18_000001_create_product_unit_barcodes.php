<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // One row per physical unit: every received piece carries its own unique barcode.
    public function up(): void
    {
        if (Schema::hasTable('product_unit_barcodes')) return;
        Schema::create('product_unit_barcodes', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('workspace_id')->nullable()->index();
            $table->unsignedInteger('productId')->index();
            $table->string('receiptId', 120)->index();
            $table->string('barcode', 80);
            $table->string('status', 20)->default('In Stock');
            $table->string('transaction_uuid', 30)->nullable()->index();
            $table->timestamp('created_at')->nullable();
            $table->unique(['workspace_id', 'barcode']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('product_unit_barcodes');
    }
};
