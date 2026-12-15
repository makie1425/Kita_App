<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\FifoInventory;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class InventoryWorkflowTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Concerns\UsesWorkspaceFixtures;

    private int $batch;

    protected function setUp(): void
    {
        parent::setUp();
        $manager = User::factory()->create(['role' => 'manager']);
        $this->assignWorkspace($manager);
        $this->actingAs($manager);
        $this->insertFixture('categories', ['name' => 'Test', 'status' => 'Active']);
        $this->insertFixture('products', ['id' => 1, 'name' => 'Test item', 'category' => 'Test', 'status' => 'Active', 'stock' => 10, 'unitPrice' => 5, 'price' => 10, 'stockUnit' => 'Piece']);
        FifoInventory::receive(1, 10, 5, now()->toDateString(), batch: 'B1', expiry: now()->addDays(5)->toDateString());
        $this->batch = DB::table('inventory_batches')->value('id');
    }

    private function event(array $extra = []): array
    {
        return array_replace(['requestKey' => (string) Str::uuid(), 'batchId' => $this->batch, 'quantity' => 2, 'type' => 'Write-off', 'reason' => 'Damaged'], $extra);
    }

    public function test_batch_actions_are_atomic_idempotent_and_validated(): void
    {
        $d = $this->event();
        $this->postJson('/api/inventory/workflows/events', $d)->assertCreated();
        $this->postJson('/api/inventory/workflows/events', $d)->assertOk();
        $this->assertDatabaseHas('products', ['id' => 1, 'stock' => 8]);
        $this->assertDatabaseHas('inventory_batches', ['id' => $this->batch, 'quantityRemaining' => 8]);
        $this->assertDatabaseCount('stock_movements', 1);
        $this->postJson('/api/inventory/workflows/events', $this->event(['quantity' => 9]))->assertUnprocessable();
        $this->postJson('/api/inventory/workflows/events', $this->event(['type' => 'Transfer']))->assertUnprocessable();
        $this->postJson('/api/inventory/workflows/events', $this->event(['type' => 'Transfer', 'destination' => 'Warehouse B']))->assertCreated();
        $this->assertDatabaseHas('products', ['id' => 1, 'stock' => 6]);
        $this->getJson('/api/inventory/workflows')->assertOk()->assertJsonCount(2, 'events')->assertJsonPath('batches.0.batchNumber', 'B1');
    }

    public function test_batch_movement_is_totalled_by_kind_not_per_transaction(): void
    {
        $this->postJson('/api/inventory/workflows/events', $this->event(['quantity' => 2, 'type' => 'Write-off']))->assertCreated();
        $this->postJson('/api/inventory/workflows/events', $this->event(['quantity' => 1, 'type' => 'Disposal']))->assertCreated();
        FifoInventory::consume(1, 1, 'checkout', 'sale-1');
        FifoInventory::consume(1, 2, 'checkout', 'sale-2');
        $movement = $this->getJson('/api/inventory/workflows')->assertOk()->json('batches.0.movement');
        $this->assertSame(['received' => 10, 'sold' => 3, 'returnedToStock' => 0, 'writtenOff' => 2, 'disposed' => 1, 'supplierReturned' => 0, 'transferred' => 0, 'other' => 0, 'onHand' => 4], $movement);
        $this->assertArrayNotHasKey('transactions', $movement);
    }

    public function test_recall_requires_entire_batch(): void
    {
        $this->postJson('/api/inventory/workflows/events', $this->event(['type' => 'Recall']))->assertUnprocessable();
        $this->postJson('/api/inventory/workflows/events', $this->event(['type' => 'Recall', 'quantity' => 10]))->assertCreated();
        $this->assertDatabaseHas('products', ['id' => 1, 'stock' => 10]);
        $this->assertDatabaseHas('inventory_batches', ['id' => $this->batch, 'recalled' => true, 'quantityRemaining' => 10]);
    }

    public function test_counts_reconcile_surplus_and_shortage_and_hide_blind_expected(): void
    {
        $id = $this->postJson('/api/inventory/workflows/counts', ['mode' => 'Blind'])->assertCreated()->json('id');
        $this->getJson('/api/inventory/workflows')->assertOk()->assertJsonMissingPath('counts.0.lines.0.expected');
        $this->postJson('/api/inventory/workflows/counts', ['mode' => 'Full'])->assertConflict();
        $payload = ['action' => 'Complete', 'reason' => 'Verified physical count', 'lines' => [['productId' => 1, 'counted' => 12]]];
        $this->postJson('/api/inventory/workflows/counts/'.$id, $payload)->assertOk();
        $this->assertDatabaseHas('products', ['id' => 1, 'stock' => 12]);
        $this->assertDatabaseHas('inventory_batches', ['source' => 'count_surplus', 'quantityRemaining' => 2]);
        $this->postJson('/api/inventory/workflows/counts/'.$id, $payload)->assertConflict();
        $id = $this->postJson('/api/inventory/workflows/counts', ['mode' => 'Cycle', 'category' => 'Test'])->assertCreated()->json('id');
        $payload['lines'][0]['counted'] = 7;
        $this->postJson('/api/inventory/workflows/counts/'.$id, $payload)->assertOk();
        $this->assertDatabaseHas('products', ['id' => 1, 'stock' => 7]);
        $this->assertEquals(7, DB::table('inventory_batches')->sum('quantityRemaining'));
    }

    public function test_recalled_return_stays_in_quarantine_without_becoming_sellable(): void
    {
        $this->insertFixture('transactions', ['uuid' => 'SALE-1', 'status' => 'Unused', 'cashierId' => $this->fixtureManager->id, 'cashierRole' => 'manager']);
        DB::transaction(function () {
            FifoInventory::consume(1, 2, 'checkout', 'SALE-1');
            DB::table('products')->where('id', 1)->update(['stock' => 8]);
        });
        $this->postJson('/api/inventory/workflows/events', $this->event(['type' => 'Recall', 'quantity' => 8]))->assertCreated();
        DB::transaction(function () {
            FifoInventory::returnStock(1, 2, 'SALE-1');
            DB::table('products')->where('id', 1)->increment('stock', 2);
        });
        $this->assertDatabaseHas('inventory_batches', ['id' => $this->batch, 'quantityRemaining' => 10, 'recalled' => true]);
        $this->getJson('/api/inventory/availability')->assertOk()->assertJsonPath('products.0.stockOnHand', 10)->assertJsonPath('products.0.sellableStock', 0);
    }

    public function test_movement_requires_restart_and_cancel_preserves_stock(): void
    {
        $id = $this->postJson('/api/inventory/workflows/counts', ['mode' => 'Full'])->assertCreated()->json('id');
        $this->postJson('/api/inventory/workflows/events', $this->event())->assertCreated();
        $this->postJson('/api/inventory/workflows/counts/'.$id, ['action' => 'Complete', 'reason' => 'Counted', 'lines' => [['productId' => 1, 'counted' => 10]]])->assertConflict();
        $this->assertDatabaseHas('products', ['id' => 1, 'stock' => 8]);
        $this->postJson('/api/inventory/workflows/counts/'.$id, ['action' => 'Cancel', 'reason' => 'Restart'])->assertOk();
    }

    public function test_archive_blocks_open_stock_counts_without_changing_product(): void
    {
        $id=$this->postJson('/api/inventory/workflows/counts',['mode'=>'Full'])->assertCreated()->json('id');
        $this->postJson('/api/inventory/workflows/archive',['kind'=>'products','ids'=>['1']])->assertConflict();
        $this->assertDatabaseHas('products',['id'=>1,'status'=>'Active']);
        $this->postJson('/api/inventory/workflows/counts/'.$id,['action'=>'Cancel','reason'=>'Finished'])->assertOk();
        DB::table('products')->where('id',1)->update(['stock'=>0]);
        $this->postJson('/api/inventory/workflows/archive',['kind'=>'products','ids'=>['1']])->assertOk();
        $this->postJson('/api/inventory/workflows/archive',['kind'=>'products','ids'=>['1'],'action'=>'restore'])->assertOk();
        $this->assertDatabaseHas('products',['id'=>1,'status'=>'Active','stock'=>0]);
    }

    public function test_inventory_supplier_filter_includes_linked_products_and_matches_stock_filter(): void
    {
        $supplier=DB::table('suppliers')->insertGetId(['name'=>'Linked supplier','workspace_id'=>$this->fixtureWorkspace]);
        DB::table('supplier_products')->insert(['supplierId'=>$supplier,'productId'=>1,'costPrice'=>5,'workspace_id'=>$this->fixtureWorkspace]);
        $this->getJson('/api/inventory-history?supplierId='.$supplier.'&activeOnly=1')->assertOk()->assertJsonCount(1,'products');
        $this->getJson('/api/inventory-history?supplierId='.$supplier.'&stockCondition=out')->assertOk()->assertJsonCount(0,'products');
    }

    public function test_products_with_stock_cannot_be_archived(): void
    {
        $this->postJson('/api/inventory/workflows/archive',['kind'=>'products','ids'=>['1']])->assertConflict();
        $this->assertDatabaseHas('products',['id'=>1,'status'=>'Active','stock'=>10]);
    }

    public function test_archive_persists_and_cashiers_are_denied(): void
    {
        DB::table('products')->where('id',1)->update(['stock'=>0]);
        $this->postJson('/api/inventory/workflows/archive', ['kind' => 'products', 'ids' => ['1']])->assertOk();
        $this->assertDatabaseHas('products', ['id' => 1, 'status' => 'Inactive', 'archivedAt' => now()->toDateString()]);
        $this->actingAs($this->assignMember(User::factory()->create(['role' => 'cashier'])));
        $this->getJson('/api/inventory/workflows')->assertForbidden();
        $this->postJson('/api/inventory/workflows/events',$this->event())->assertForbidden();
        $this->postJson('/api/inventory/workflows/counts',['mode' => 'Full'])->assertForbidden();
    }
}
