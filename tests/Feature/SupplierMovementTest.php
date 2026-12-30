<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class SupplierMovementTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Concerns\UsesWorkspaceFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        // These fixtures are dated in December 2026 and reports stop at the current date.
        $this->travelTo(\Carbon\Carbon::parse('2026-12-31 12:00:00', 'Asia/Manila'));
        $manager = User::factory()->create(['role' => 'manager']);
        $this->assignWorkspace($manager);
        $this->actingAs($manager);
        $this->insertFixture('suppliers', [['id' => 1, 'name' => 'ABC', 'status' => 'Active'], ['id' => 2, 'name' => 'XYZ', 'status' => 'Active']]);
    }

    private function batch(int $supplier, string $po, int $product, int $received, int $remaining, string $date = '2026-12-01'): int
    {
        $this->insertFixture('receiving_records', ['id' => 'RCV-'.$po.'-'.$product, 'poId' => $po, 'date' => $date]);

        return DB::table('inventory_batches')->insertGetId(['productId' => $product, 'receiptId' => 'RCV-'.$po.'-'.$product, 'supplierId' => $supplier, 'quantityReceived' => $received,
            'quantityRemaining' => $remaining, 'unitCost' => 5, 'receivedDate' => $date, 'source' => 'purchase_receiving', 'created_at' => now(), 'workspace_id' => $this->fixtureWorkspace]);
    }

    private function sale(int $batch, int $product, string $uuid, int $qty, int $returned = 0, ?string $void = null): void
    {
        DB::table('inventory_allocations')->insert(['batchId' => $batch, 'productId' => $product, 'referenceType' => 'checkout', 'referenceId' => $uuid, 'quantity' => $qty,
            'returnedQuantity' => $returned, 'unitCost' => 5, 'created_at' => now(), 'workspace_id' => $this->fixtureWorkspace]);
        if ($void) {
            DB::table('transaction_approvals')->insert(['transaction_uuid' => $uuid, 'manager_id' => 1, 'requested_by' => 1, 'action' => $void, 'reason' => 'test', 'created_at' => now(), 'updated_at' => now(), 'workspace_id' => $this->fixtureWorkspace]);
        }
    }

    private function event(int $batch, int $product, string $type, int $qty, string $reason): void
    {
        DB::table('inventory_events')->insert(['requestKey' => uniqid(), 'batchId' => $batch, 'productId' => $product, 'type' => $type, 'quantity' => $qty, 'reason' => $reason,
            'actor' => 'tester', 'created_at' => now(), 'workspace_id' => $this->fixtureWorkspace]);
    }

    public function test_counts_sold_voided_returned_and_written_off_units_per_order_and_product(): void
    {
        $a = $this->batch(1, 'PO-1', 10, 100, 70);
        $b = $this->batch(1, 'PO-1', 11, 50, 40);
        $c = $this->batch(1, 'PO-2', 10, 40, 40, '2026-12-05');
        $this->sale($a, 10, 'T-1', 20);
        $this->sale($a, 10, 'T-2', 5, 5, 'void');
        $this->sale($a, 10, 'T-3', 4, 2, 'refund');
        $this->sale($b, 11, 'T-4', 10);
        $this->event($a, 10, 'Write-off', 3, 'Expired');
        $this->event($a, 10, 'Supplier return', 2, 'Damaged');
        $other = $this->batch(2, 'PO-9', 10, 999, 999);
        $this->sale($other, 10, 'T-9', 500);

        $json = $this->getJson('/api/suppliers/1/stock-movement')->assertOk()->json();

        $this->assertSame(['received' => 190, 'sold' => 39, 'voided' => 5, 'returned' => 2, 'writtenOff' => 3, 'toSupplier' => 2, 'remaining' => 150], $json['summary']);
        $this->assertSame(['PO-2', 'PO-1'], array_column($json['orders'], 'poId'));
        $po1 = collect($json['orders'])->firstWhere('poId', 'PO-1');
        $this->assertSame(150, $po1['totals']['received']);
        $first = collect($po1['products'])->firstWhere('productId', 10);
        $this->assertSame(29, $first['totals']['sold']);
        $this->assertSame(['Expired'], $first['reasons']);
        $byProduct = collect($json['products'])->keyBy('productId');
        $this->assertSame(140, $byProduct[10]['totals']['received']);
        $this->assertSame(50, $byProduct[11]['totals']['received']);
    }

    public function test_date_filter_limits_the_deliveries_counted(): void
    {
        $this->batch(1, 'PO-1', 10, 100, 100, '2026-11-01');
        $this->batch(1, 'PO-2', 10, 40, 40, '2026-12-05');
        $json = $this->getJson('/api/suppliers/1/stock-movement?from=2026-12-01&to=2026-12-31')->assertOk()->json();
        $this->assertSame(40, $json['summary']['received']);
    }

    public function test_unknown_supplier_and_cashier_are_rejected(): void
    {
        $this->getJson('/api/suppliers/99/stock-movement')->assertNotFound();
        $this->actingAs(User::factory()->create(['role' => 'cashier']));
        $this->getJson('/api/suppliers/1/stock-movement')->assertForbidden();
    }

    public function test_supplier_categories_can_be_added_listed_and_replaced(): void
    {
        $this->insertFixture('categories', [['name' => 'Snacks', 'status' => 'Active'], ['name' => 'Beverages', 'status' => 'Active']]);
        $base = ['name' => 'ABC', 'contact' => '', 'phone' => '', 'email' => '', 'address' => '', 'notes' => ''];

        $this->patchJson('/api/suppliers/1', $base + ['categories' => ['Snacks', 'Beverages']])->assertOk();
        $this->assertSame(['Beverages', 'Snacks'], DB::table('supplier_categories')->where('supplierId', 1)->orderBy('category')->pluck('category')->all());

        $this->patchJson('/api/suppliers/1', $base + ['categories' => ['Snacks']])->assertOk();
        $this->assertSame(['Snacks'], DB::table('supplier_categories')->where('supplierId', 1)->pluck('category')->all());

        $this->patchJson('/api/suppliers/1', $base)->assertOk();
        $this->assertSame(1, DB::table('supplier_categories')->where('supplierId', 1)->count());

        $this->patchJson('/api/suppliers/1', $base + ['categories' => ['Not a category']])->assertStatus(422);
        $this->assertSame(0, DB::table('supplier_categories')->where('supplierId', 2)->count());
    }
}
