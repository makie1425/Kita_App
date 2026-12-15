<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // The same brand name may exist in different categories, but only once inside one category.
    public function up(): void
    {
        Schema::table('brands', function (Blueprint $table) {
            $table->dropUnique(['workspace_id', 'name']);
            $table->unique(['workspace_id', 'category', 'name']);
        });
    }

    public function down(): void
    {
        Schema::table('brands', function (Blueprint $table) {
            $table->dropUnique(['workspace_id', 'category', 'name']);
            $table->unique(['workspace_id', 'name']);
        });
    }
};
