<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class TransactionHistoryOrderTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Concerns\UsesWorkspaceFixtures;

    public function test_cashier_bootstrap_skips_management_history_queries(): void
    {
        config(['workspaces.enabled' => true]);
        $cashier = User::factory()->create(['role' => 'cashier']);
        $this->assignWorkspace(User::factory()->create(['role' => 'manager']), $cashier);
        $this->actingAs($cashier);
        DB::enableQueryLog();
        try {
            $this->getJson('/api/kita-data')->assertOk()
                ->assertJsonPath('PURCHASE_ORDERS', [])
                ->assertJsonPath('SALES_LOG', []);
            $queries = implode("\n", array_column(DB::getQueryLog(), 'query'));
            foreach (['purchase_orders', 'receiving_records', 'field_version_history', 'sales_log', 'batch_recall_affected'] as $table) {
                $this->assertDoesNotMatchRegularExpression('/from\s+["`]?'.preg_quote($table, '/').'["`]?\b/i', $queries);
            }
        } finally {
            DB::disableQueryLog();
            DB::flushQueryLog();
        }
    }

    public function test_newest_checkout_is_first_even_when_uuid_sorts_after_older_sales(): void
    {
        $cashier=User::factory()->create(['role'=>'cashier']);$this->assignWorkspace(User::factory()->create(['role'=>'manager']),$cashier);$this->actingAs($cashier);
        foreach (['TXN-yesterday', 'TXN-A-older', 'TXN-Z-newest'] as $index => $uuid) {
            $this->insertFixture('transactions', ['uuid' => $uuid, 'date' => $index === 0 ? now()->subDay()->toDateString() : now()->toDateString(), 'status' => 'Unused', 'cashierId'=>$cashier->id,'cashierRole'=>'cashier']);
            $this->insertFixture('transaction_lines', ['transaction_uuid' => $uuid, 'productId' => 1,
                'name' => 'Test product', 'qty' => 1, 'unitPrice' => 10, 'lineTotal' => 10,
                'created_at' => now(), 'updated_at' => now()]);
        }
        $this->insertFixture('transactions', ['uuid' => 'TXN-legacy', 'date' => now()->subDays(2)->toDateString(), 'cashierId'=>$cashier->id,'cashierRole'=>'cashier']);
        DB::table('transaction_lines')->where('transaction_uuid', 'TXN-A-older')->update(['updated_at' => now()->addHour(), 'refundedQty' => 1]);
        $this->getJson('/api/kita-data')->assertOk()
            ->assertJsonPath('TRANSACTIONS.0.uuid', 'TXN-Z-newest')
            ->assertJsonPath('TRANSACTIONS.1.uuid', 'TXN-A-older')
            ->assertJsonPath('TRANSACTIONS.2.uuid', 'TXN-yesterday')
            ->assertJsonPath('TRANSACTIONS.3.uuid', 'TXN-legacy');
    }
}
