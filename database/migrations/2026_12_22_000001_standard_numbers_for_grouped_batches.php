<?php

use App\Services\ReceivingNumber;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    // Rename the grouped batches from BATCH-001 to the same BATCH-mm-dd-yy-00001 format every other batch uses.
    public function up(): void
    {
        DB::transaction(function () {
            $groups = DB::table('inventory_batches')->where('source', 'batch_group')->orderBy('id')->get(['id', 'batchNumber', 'workspace_id'])
                ->filter(fn ($b) => preg_match('/^BATCH-\d{3}$/', (string) $b->batchNumber))
                ->groupBy(fn ($b) => $b->workspace_id.'|'.$b->batchNumber);
            foreach ($groups as $rows) {
                DB::table('inventory_batches')->whereIn('id', $rows->pluck('id')->all())->update(['batchNumber' => ReceivingNumber::next('BATCH')]);
            }
        });
    }

    public function down(): void
    {
    }
};
