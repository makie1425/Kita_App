<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class BatchPriceTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Concerns\UsesWorkspaceFixtures;

    private User $manager;

    private int $product;

    protected function setUp(): void
    {
        parent::setUp();
        $this->manager = User::factory()->create(['role' => 'manager']);
        $this->assignWorkspace($this->manager);
        $this->actingAs($this->manager);
        $this->product = DB::table('products')->insertGetId(\App\Services\WorkspaceWrite::owned(['name' => 'Sprite', 'price' => 53, 'stock' => 20, 'status' => 'Active']));
    }

    private function batch(array $values = []): int
    {
        return DB::table('inventory_batches')->insertGetId(\App\Services\WorkspaceWrite::owned($values + ['productId' => $this->product, 'quantityReceived' => 10, 'quantityRemaining' => 10, 'unitCost' => 40, 'source' => 'test', 'created_at' => now(), 'receivedDate' => now()->toDateString(), 'sellingPrice' => null]));
    }

    public function test_only_the_chosen_batch_changes_and_the_change_is_audited(): void
    {
        $first = $this->batch();
        $second = $this->batch();
        $this->patchJson("/api/inventory-batches/$second/price", ['sellingPrice' => 60.5, 'reason' => 'Supplier increase'])->assertOk();
        $this->assertDatabaseHas('inventory_batches', ['id' => $second, 'sellingPrice' => 60.5]);
        $this->assertDatabaseHas('inventory_batches', ['id' => $first, 'sellingPrice' => null]);
        $this->assertDatabaseHas('products', ['id' => $this->product, 'price' => 53]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'Changed batch selling price']);
    }

    public function test_price_and_reason_are_required_and_cashiers_are_refused(): void
    {
        $batch = $this->batch();
        $url = "/api/inventory-batches/$batch/price";
        $this->patchJson($url, ['sellingPrice' => 0, 'reason' => 'x'])->assertUnprocessable();
        $this->patchJson($url, ['sellingPrice' => 60])->assertUnprocessable();
        $this->patchJson($url, ['sellingPrice' => 53, 'reason' => 'x'])->assertUnprocessable();
        $this->patchJson('/api/inventory-batches/999999/price', ['sellingPrice' => 60, 'reason' => 'x'])->assertNotFound();
        $cashier = User::factory()->create(['role' => 'cashier']);
        $this->assignMember($cashier);
        $this->actingAs($cashier)->patchJson($url, ['sellingPrice' => 60, 'reason' => 'x'])->assertForbidden();
        $this->assertDatabaseHas('inventory_batches', ['id' => $batch, 'sellingPrice' => null]);
    }
}
