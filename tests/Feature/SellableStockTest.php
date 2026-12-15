<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\FifoInventory;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class SellableStockTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Concerns\UsesWorkspaceFixtures;

    private User $manager;

    private User $cashier;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-10-13 12:00:00'));
        $this->manager = User::factory()->create(['role' => 'manager', 'approval_pin' => Hash::make('1234')]);
        $this->cashier = User::factory()->create(['role' => 'cashier']);
        $this->assignWorkspace($this->manager, $this->cashier);
        $this->actingAs($this->manager);
        $this->postJson('/api/cashier-shifts', ['openingCash'=>100] + $this->shiftApproval())->assertCreated();
        $this->actingAs($this->cashier)->postJson('/api/cashier-shifts', ['openingCash'=>100] + $this->shiftApproval())->assertCreated();
        $this->actingAs($this->manager);
        $this->insertFixture('categories', ['name' => 'Food', 'status' => 'Active']);
        $this->insertFixture('products', ['id' => 1, 'name' => 'Milk', 'category' => 'Food', 'status' => 'Active', 'stock' => 0, 'price' => 20, 'unitPrice' => 10]);
        Http::preventStrayRequests();
    }

    public function test_stock_preflight_resolves_scope_once_without_product_write_lock(): void
    {
        $this->batch(5, '2027-01-01');
        $queries=[];
        DB::listen(function($q) use (&$queries){$queries[]=$q->sql;});
        $this->getJson('/api/inventory/availability?productId=1&quantity=1')->assertOk();
        $owners=array_filter($queries,fn($sql)=>str_contains($sql, 'users" as "owner'));
        $this->assertCount(1,$owners);
        $this->assertStringNotContainsString('for update',strtolower(implode(' ', $queries)));
        $other=User::factory()->create(['role'=>'manager']);
        $this->actingAs($other)->getJson('/api/inventory/availability?productId=1&quantity=1')->assertNotFound();
    }

    public function test_cart_preflight_returns_only_requested_products_and_denies_other_workspaces(): void
    {
        $this->batch(5, '2027-01-01');
        $this->insertFixture('products', ['id'=>2,'name'=>'Rice','category'=>'Food','status'=>'Active','stock'=>2,'price'=>30,'unitPrice'=>10]);
        $this->getJson('/api/inventory/availability?productIds[]=1')->assertOk()->assertJsonCount(1,'products')->assertJsonPath('products.0.id',1)->assertJsonPath('products.0.sellableStock',5);
        $this->getJson('/api/inventory/availability?productIds[]=1&productIds[]=2')->assertOk()->assertJsonCount(2,'products');
        $this->getJson('/api/inventory/availability?productIds[]=999999')->assertNotFound();
        $this->getJson('/api/inventory/availability?productIds[]=1&productIds[]=1')->assertUnprocessable();
        $this->getJson('/api/inventory/availability?productId=1&quantity=1&productIds[]=2')->assertUnprocessable();
        $this->actingAs(User::factory()->create(['role'=>'manager']))->getJson('/api/inventory/availability?productIds[]=1')->assertNotFound();
    }

    private function batch(int $qty, ?string $expiry = null, bool $recalled = false, string $received = '2026-10-01', int $cost = 10): int
    {
        FifoInventory::receive(1, $qty, $cost, $received, batch: 'B-'.Str::random(5), expiry: $expiry);
        $id = (int) DB::table('inventory_batches')->max('id');
        DB::table('inventory_batches')->where('id', $id)->update(['recalled' => $recalled]);
        DB::table('products')->where('id', 1)->increment('stock', $qty);

        return $id;
    }

    private function event(int $batch, string $type, int $quantity, ?string $key = null)
    {
        return $this->postJson('/api/inventory/workflows/events', ['requestKey' => $key ?? (string) Str::uuid(), 'batchId' => $batch, 'type' => $type, 'quantity' => $quantity, 'reason' => 'Verified by manager']);
    }

    private function sale(int $quantity, string $uuid = 'STOCK-SALE')
    {
        return $this->postJson('/api/transactions', ['uuid' => $uuid, 'items' => [['productId' => 1, 'qty' => $quantity]], 'paymentMode' => 'Cash', 'tendered' => 1000]);
    }

    public function test_purchase_request_data_avoids_mysql_reserved_alias_and_preserves_overlap_totals(): void
    {
        $this->batch(3, '2026-10-20');
        $this->batch(2, '2026-10-12', true);
        DB::connection()->enableQueryLog();
        try {
            $this->getJson('/api/kita-data')->assertOk()
                ->assertJsonPath('PRODUCTS.0.stockOnHand', 5)
                ->assertJsonPath('PRODUCTS.0.sellableStock', 3)
                ->assertJsonPath('PRODUCTS.0.expiredRecalledStock', 2)
                ->assertJsonStructure(['ITEM_REQUESTS', 'SUPPLIERS', 'CATEGORIES']);
            // SQLite accepts BOTH as an alias; production MySQL rejects it.
            $queries = collect(DB::getQueryLog())->pluck('query')->implode("\n");
            $this->assertDoesNotMatchRegularExpression('/\\bas\\s+both\\b/i', $queries);
        } finally {
            DB::connection()->disableQueryLog();
            DB::connection()->flushQueryLog();
        }
    }

    public function test_mixed_batches_have_exact_physical_and_sellable_totals_without_double_counting(): void
    {
        $this->batch(3, '2026-10-20');
        $this->batch(2, '2026-10-12');
        $this->batch(4, '2026-10-20', true);
        $this->batch(1, '2026-10-12', true);
        $this->batch(2);
        $this->getJson('/api/inventory/availability')->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('products.0.stockOnHand', 12)->assertJsonPath('products.0.sellableStock', 5)
            ->assertJsonPath('products.0.expiredStock', 3)->assertJsonPath('products.0.recalledStock', 5)
            ->assertJsonPath('products.0.expiredRecalledStock', 1)->assertJsonPath('products.0.unavailableStock', 7);
        $this->getJson('/api/inventory-history')->assertOk()->assertJsonPath('products.0.stockOnHand', 12)->assertJsonPath('products.0.sellableStock', 5);
        $this->getJson('/reports/data?type=inventory')->assertOk()->assertJsonPath('rows.0.stockOnHand', 12)->assertJsonPath('rows.0.sellableStock', 5)->assertJsonPath('rows.0.recalledStock', 5);
    }

    public function test_recall_release_and_disposal_preserve_physical_stock_until_actual_removal(): void
    {
        $id = $this->batch(5, '2026-10-20');
        $key = (string) Str::uuid();
        $this->event($id, 'Recall', 5, $key)->assertCreated();
        $this->event($id, 'Recall', 5, $key)->assertOk();
        $this->assertDatabaseHas('products', ['id' => 1, 'stock' => 5]);
        $this->assertDatabaseCount('inventory_allocations', 0);
        $this->assertDatabaseHas('stock_movements', ['referenceType' => 'recall', 'quantityChange' => 0]);
        $this->getJson('/api/inventory/availability?productId=1&quantity=1')->assertUnprocessable()->assertSee('Recalled');
        $this->sale(1)->assertUnprocessable();
        $this->event($id, 'Release recall', 5)->assertCreated();
        $this->getJson('/api/inventory/availability?productId=1&quantity=5')->assertOk();
        $this->event($id, 'Recall', 5)->assertCreated();
        $this->event($id, 'Disposal', 2)->assertCreated();
        $this->getJson('/api/inventory/availability')->assertJsonPath('products.0.stockOnHand', 3)->assertJsonPath('products.0.recalledStock', 3)->assertJsonPath('products.0.sellableStock', 0);
        $this->travel(8)->days();
        $this->event($id, 'Release recall', 3)->assertCreated();
        $this->getJson('/api/inventory/availability')->assertJsonPath('products.0.sellableStock', 0)->assertJsonPath('products.0.expiredStock', 3);
    }

    public function test_checkout_rechecks_after_selection_and_fefo_skips_ineligible_batches(): void
    {
        $this->batch(3, '2026-10-12');
        $this->batch(3, '2026-11-01', true);
        $older = $this->batch(2, '2026-11-01', false, '2026-10-02', 9);
        $newer = $this->batch(3, '2026-10-30', false, '2026-10-03', 12);
        $this->actingAs($this->cashier)->getJson('/api/inventory/availability?productId=1&quantity=5')->assertOk();
        $this->actingAs($this->manager);
        $this->event($newer, 'Recall', 3)->assertCreated();
        $this->actingAs($this->cashier);
        $this->sale(5)->assertUnprocessable();
        $this->assertDatabaseCount('transactions', 0);
        $this->actingAs($this->manager);
        $this->event($newer, 'Release recall', 3)->assertCreated();
        $this->sale(4)->assertCreated();
        $this->assertDatabaseHas('inventory_allocations', ['batchId' => $older, 'quantity' => 1, 'unitCost' => 9]);
        $this->assertDatabaseHas('inventory_allocations', ['batchId' => $newer, 'quantity' => 3, 'unitCost' => 12]);
        $this->getJson('/api/inventory/availability')->assertJsonPath('products.0.stockOnHand', 7)->assertJsonPath('products.0.sellableStock', 1);
        $this->sale(2, 'SECOND')->assertUnprocessable();
    }

    public function test_expiry_rollover_and_return_keep_goods_physical_but_not_sellable(): void
    {
        $this->batch(4, '2026-10-14');
        $this->sale(2)->assertCreated();
        $this->travel(1)->days();
        $this->getJson('/api/inventory/availability?productId=1&quantity=1')->assertUnprocessable()->assertSee('Expired');
        $this->patchJson('/api/transactions/STOCK-SALE', ['action' => 'refund', 'refund_classification' => 'Returnable', 'reason' => 'Physically returned to quarantine', 'manager_id' => $this->manager->id, 'manager_pin' => '1234'])->assertOk();
        $this->getJson('/api/inventory/availability')->assertJsonPath('products.0.stockOnHand', 4)->assertJsonPath('products.0.sellableStock', 0)->assertJsonPath('products.0.expiredStock', 4);
    }

    public function test_damaged_refund_is_written_off_against_its_batch_and_traceable(): void
    {
        $batch = $this->batch(4);
        $this->sale(3)->assertCreated();
        $this->patchJson('/api/transactions/STOCK-SALE', ['action' => 'refund', 'refund_classification' => 'Damaged', 'reason' => 'Crushed in transit', 'manager_id' => $this->manager->id, 'manager_pin' => '1234'])->assertOk();

        // Not restocked: the unit left at the sale and does not come back.
        $this->assertSame(1, (int) DB::table('products')->where('id', 1)->value('stock'));
        $this->assertSame(1, (int) DB::table('inventory_batches')->where('id', $batch)->value('quantityRemaining'));
        $event = DB::table('inventory_events')->where('batchId', $batch)->first();
        $this->assertSame('Write-off', $event->type);
        $this->assertSame(3, (int) $event->quantity);
        $this->assertStringContainsString('Damaged', $event->reason);
        $this->assertStringContainsString($this->manager->name, $event->reason);
        $this->assertNotEmpty($event->actor);

        $remark = \App\Services\InventoryLedger::describe(collect([(object) ['referenceType' => 'refund_write_off', 'referenceId' => 'STOCK-SALE', 'productId' => 1, 'quantityChange' => 0]]))->first()->remarks;
        $this->assertStringContainsString('3 returned and written off (Damaged)', $remark);
    }

    public function test_restocked_refund_does_not_create_a_write_off(): void
    {
        $this->batch(4);
        $this->sale(2)->assertCreated();
        $this->patchJson('/api/transactions/STOCK-SALE', ['action' => 'refund', 'refund_classification' => 'Cancellation', 'reason' => 'Changed mind', 'manager_id' => $this->manager->id, 'manager_pin' => '1234'])->assertOk();
        $this->assertDatabaseCount('inventory_events', 0);
    }

    public function test_inactive_category_mismatched_balances_and_manual_quantities_fail_closed(): void
    {
        $this->batch(2);
        foreach ([0, -1, 1.5, 3] as $quantity) {
            $this->getJson('/api/inventory/availability?productId=1&quantity='.$quantity)->assertUnprocessable();
        }
        DB::table('categories')->where('name', 'Food')->update(['status' => 'Inactive']);
        $this->getJson('/api/inventory/availability')->assertJsonPath('products.0.sellableStock', 0);
        $this->sale(1)->assertUnprocessable();
        DB::table('categories')->where('name', 'Food')->update(['status' => 'Active']);
        DB::table('products')->where('id', 1)->update(['stock' => 7]);
        $this->getJson('/api/inventory/availability')->assertJsonPath('products.0.stockOnHand', 2)->assertJsonPath('products.0.stockMismatch', true)->assertJsonPath('products.0.sellableStock', 0);
        $this->sale(1)->assertUnprocessable();
    }

    public function test_reorder_alerts_use_available_quantity_and_value_uses_each_batch_cost(): void
    {
        $this->batch(8, '2026-10-12', false, '2026-10-01', 10);
        $this->batch(2, '2026-11-01', false, '2026-10-02', 20);
        DB::table('products')->where('id', 1)->update(['minStock'=>3, 'unitPrice'=>999]);
        $this->getJson('/api/inventory/availability')->assertOk()
            ->assertJsonPath('products.0.stockOnHand', 10)->assertJsonPath('products.0.sellableStock', 2)
            ->assertJsonPath('products.0.needsReorder', true)->assertJsonPath('products.0.stockCondition', 'Low Stock')
            ->assertJsonPath('products.0.inventoryValue', 120)->assertJsonPath('products.0.reorderShortfall', 1);
        $this->getJson('/api/inventory-history?lowStock=1')->assertOk()->assertJsonCount(1, 'products')->assertJsonPath('products.0.inventoryValue', 120);
        $this->getJson('/reports/data?type=inventory&lowStock=1')->assertOk()->assertJsonCount(1, 'rows')->assertJsonPath('rows.0.inventoryValue', 120);
        DB::table('products')->where('id', 1)->update(['status'=>'Inactive']);
        $this->getJson('/api/inventory-history?lowStock=1')->assertOk()->assertJsonCount(0, 'products');
    }

    public function test_pending_wallet_stock_is_physically_present_and_recall_blocks_late_payment_confirmation(): void
    {
        config(['services.paymongo.secret' => 'sk_test_example', 'services.paymongo.webhook_secret' => 'secret']);
        $batch = $this->batch(2, '2026-10-20');
        Http::fake(['*/checkout_sessions' => Http::response(['data' => ['id' => 'cs_test', 'attributes' => ['checkout_url' => 'https://checkout.paymongo.com/test']]])]);
        $this->postJson('/api/payments/paymongo/checkout', ['uuid' => 'WALLET', 'provider' => 'QR Ph', 'stockItems' => [['productId' => 1, 'qty' => 2]]])->assertOk();
        $this->getJson('/api/inventory/availability')->assertJsonPath('products.0.stockOnHand', 2)->assertJsonPath('products.0.reservedStock', 2)->assertJsonPath('products.0.sellableStock', 0);
        $this->getJson('/api/inventory-history')->assertOk()->assertJsonPath('products.0.inventoryValue', 20)
            ->assertJsonPath('batches.0.inventoryValue', 20)->assertJsonPath('movements.0.transactionType', 'Payment reservation')
            ->assertJsonPath('movements.0.quantityOut', 2)->assertJsonPath('movements.0.quantityIn', 0)
            ->assertJsonPath('movements.0.balanceBasis', 'Unreserved book quantity')->assertSee('physical stock has not left');
        $this->postJson('/api/inventory/workflows/counts', ['mode' => 'Full'])->assertConflict();
        $this->event($batch, 'Recall', 0)->assertCreated();
        $this->getJson('/api/inventory/availability')->assertJsonPath('products.0.recalledStock', 2);
        $session = ['id' => 'cs_test', 'attributes' => ['metadata' => ['transaction_uuid' => 'WALLET'], 'livemode' => false, 'payments' => [['id' => 'pay_test', 'attributes' => ['status' => 'paid', 'currency' => 'PHP', 'amount' => 4000]]]]];
        Http::fake(['*/checkout_sessions/cs_test' => Http::response(['data' => $session])]);
        $raw = json_encode(['data' => ['type' => 'checkout_session.payment.paid', 'data' => $session]]);
        $timestamp = time();
        $this->call('POST', '/api/payments/paymongo/webhook', [], [], [], ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json', 'HTTP_PAYMONGO_SIGNATURE' => 't='.$timestamp.',te='.hash_hmac('sha256', $timestamp.'.'.$raw, 'secret')], $raw)->assertConflict();
        $this->assertDatabaseCount('sales_log', 0);
        $this->assertDatabaseHas('transactions', ['uuid' => 'WALLET', 'status' => 'Pending Payment']);
    }
}
