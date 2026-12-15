<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Each received batch can carry its own selling price; null means "use the product's price".
    public function up(): void
    {
        if (Schema::hasColumn('inventory_batches', 'sellingPrice')) return;
        Schema::table('inventory_batches', function (Blueprint $table) {
            $table->decimal('sellingPrice', 12, 2)->nullable();
        });
    }

    public function down(): void
    {
        if (! Schema::hasColumn('inventory_batches', 'sellingPrice')) return;
        Schema::table('inventory_batches', fn (Blueprint $table) => $table->dropColumn('sellingPrice'));
    }
};
