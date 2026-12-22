<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CategoryLockTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Concerns\UsesWorkspaceFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        $manager = User::factory()->create(['role' => 'manager']);
        $this->assignWorkspace($manager);
        foreach (['Snacks', 'Beverages'] as $category) {
            $this->insertFixture('categories', ['name' => $category, 'status' => 'Active', 'classification' => 'Non-Perishable']);
        }
        $this->insertFixture('suppliers', ['id' => 1, 'name' => 'Supplier', 'status' => 'Active']);
        $this->actingAs($manager);
    }

    private function addProduct(): void
    {
        $this->postJson('/api/product-master/brands', ['name' => 'Oishi', 'category' => 'Snacks', 'status' => 'Active'])->assertSuccessful();
        $brand = \Illuminate\Support\Facades\DB::table('brands')->where('name', 'Oishi')->value('id');
        $this->postJson('/api/products', [
            'name' => 'Prawn Crackers', 'category' => 'Snacks', 'vatClass' => 'VATable', 'price' => '12.50', 'stock' => 0, 'barcode' => 'BC'.uniqid(),
            'supplierId' => 1, 'purchaseUnit' => 'Piece', 'stockUnit' => 'Piece', 'conversionFactor' => 1, 'status' => 'Active',
            'brandId' => $brand, 'size' => 60, 'sizeUnit' => 'g', 'minStock' => 0, 'manufacturer' => 'Oishi Inc.',
        ])->assertSuccessful();
    }

    public function test_a_category_with_products_cannot_be_renamed_changed_or_deactivated(): void
    {
        $this->addProduct();

        $this->patchJson('/api/categories/Snacks', ['name' => 'Chips', 'status' => 'Active'])->assertStatus(422)->assertJsonFragment(['message' => 'This category has 1 product and cannot be edited. Move or archive its products first.']);
        $this->patchJson('/api/categories/Snacks', ['name' => 'Snacks', 'classification' => 'Perishable'])->assertStatus(422);
        $this->patchJson('/api/categories/Snacks', ['name' => 'Snacks', 'status' => 'Inactive'])->assertStatus(422)->assertJsonFragment(['message' => 'This category has 1 product and cannot be deactivated. Move or archive its products first.']);

        $this->assertDatabaseHas('categories', ['name' => 'Snacks', 'status' => 'Active', 'classification' => 'Non-Perishable']);
    }

    public function test_an_empty_category_can_still_be_edited_and_deactivated(): void
    {
        $this->patchJson('/api/categories/Beverages', ['name' => 'Drinks', 'status' => 'Active'])->assertOk();
        $this->patchJson('/api/categories/Drinks', ['name' => 'Drinks', 'status' => 'Inactive'])->assertOk();
        $this->patchJson('/api/categories/Drinks', ['name' => 'Drinks', 'status' => 'Active'])->assertOk();
    }

    public function test_a_brand_or_subcategory_with_stocked_products_is_locked(): void
    {
        $this->postJson('/api/product-master/subcategories', ['name' => 'Chips', 'category' => 'Snacks', 'status' => 'Active'])->assertSuccessful();
        $sub = \Illuminate\Support\Facades\DB::table('subcategories')->where('name', 'Chips')->value('id');
        $this->addProduct();
        $brand = \Illuminate\Support\Facades\DB::table('brands')->where('name', 'Oishi')->value('id');
        \Illuminate\Support\Facades\DB::table('products')->update(['subcategoryId' => $sub]);

        // No stock yet: both can still be renamed.
        $this->patchJson('/api/product-master/brands/'.$brand, ['name' => 'Oishi Foods', 'category' => 'Snacks', 'status' => 'Active'])->assertSuccessful();
        $this->patchJson('/api/product-master/subcategories/'.$sub, ['name' => 'Crisps', 'category' => 'Snacks', 'status' => 'Active'])->assertSuccessful();

        \Illuminate\Support\Facades\DB::table('products')->update(['stock' => 5]);

        $this->patchJson('/api/product-master/brands/'.$brand, ['name' => 'Oishi', 'category' => 'Snacks', 'status' => 'Active'])->assertStatus(422)->assertJsonFragment(['message' => 'This brand has 1 product with stock and cannot be edited. Sell or adjust the stock first.']);
        $this->patchJson('/api/product-master/brands/'.$brand, ['name' => 'Oishi Foods', 'category' => 'Snacks', 'status' => 'Inactive'])->assertStatus(422);
        $this->patchJson('/api/product-master/subcategories/'.$sub, ['name' => 'Chips', 'category' => 'Snacks', 'status' => 'Active'])->assertStatus(422);
        $this->patchJson('/api/product-master/subcategories/'.$sub, ['name' => 'Crisps', 'category' => 'Snacks', 'status' => 'Inactive'])->assertStatus(422);

        // Once the stock is gone they can be changed again.
        \Illuminate\Support\Facades\DB::table('products')->update(['stock' => 0]);
        $this->patchJson('/api/product-master/brands/'.$brand, ['name' => 'Oishi', 'category' => 'Snacks', 'status' => 'Active'])->assertSuccessful();
    }
}
