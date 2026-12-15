<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('supplier_categories')) return;
        Schema::create('supplier_categories', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('workspace_id')->nullable()->index();
            $table->unsignedInteger('supplierId')->index();
            $table->string('category', 100);
            $table->timestamp('created_at')->nullable();
            $table->unique(['workspace_id', 'supplierId', 'category']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('supplier_categories');
    }
};
