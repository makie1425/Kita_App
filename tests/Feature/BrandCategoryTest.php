<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class BrandCategoryTest extends TestCase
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

    private function brand(string $name, string $category): \Illuminate\Testing\TestResponse
    {
        return $this->postJson('/api/product-master/brands', ['name' => $name, 'category' => $category, 'status' => 'Active']);
    }

    private function product(int $brandId, string $category, array $extra = []): \Illuminate\Testing\TestResponse
    {
        return $this->postJson('/api/products', array_replace([
            'name' => 'Prawn Crackers', 'category' => $category, 'vatClass' => 'VATable', 'price' => '12.50', 'stock' => 0, 'barcode' => 'BC'.uniqid(),
            'supplierId' => 1, 'purchaseUnit' => 'Piece', 'stockUnit' => 'Piece', 'conversionFactor' => 1, 'status' => 'Active',
            'brandId' => $brandId, 'size' => 60, 'sizeUnit' => 'g', 'minStock' => 0, 'manufacturer' => 'Oishi Inc.',
        ], $extra));
    }

    public function test_same_brand_name_is_allowed_in_different_categories(): void
    {
        $this->brand('Oishi', 'Snacks')->assertOk();
        $this->brand('Oishi', 'Beverages')->assertOk();
        $this->assertSame(2, DB::table('brands')->where('name', 'Oishi')->count());
    }

    public function test_same_brand_name_is_rejected_inside_one_category_ignoring_case_and_spaces(): void
    {
        $this->brand('Oishi', 'Snacks')->assertOk();
        foreach (['oishi', '  OISHI ', 'Oishi'] as $name) {
            $this->brand($name, 'Snacks')->assertUnprocessable()->assertJsonValidationErrors('name');
        }
    }

    public function test_extra_spaces_inside_a_name_are_collapsed_and_symbol_only_names_are_rejected(): void
    {
        $this->brand('Nature   Spring', 'Beverages')->assertOk();
        $this->assertDatabaseHas('brands', ['name' => 'Nature Spring']);
        $this->brand('nature spring', 'Beverages')->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->brand('---', 'Snacks')->assertUnprocessable()->assertJsonValidationErrors('name');
    }

    public function test_editing_a_brand_does_not_collide_with_itself(): void
    {
        $id = $this->brand('Oishi', 'Snacks')->json('record.id');
        $this->patchJson('/api/product-master/brands/'.$id, ['name' => 'Oishi', 'category' => 'Snacks', 'status' => 'Inactive'])->assertOk();
    }

    public function test_product_must_use_a_brand_from_its_own_category(): void
    {
        $snack = $this->brand('Oishi', 'Snacks')->json('record.id');
        $drink = $this->brand('Oishi', 'Beverages')->json('record.id');
        $this->product($drink, 'Snacks')->assertUnprocessable()->assertJsonValidationErrors('brandId');
        $this->product($snack, 'Snacks')->assertCreated();
        $this->product($drink, 'Beverages', ['name' => 'Smart C+', 'size' => 500, 'sizeUnit' => 'ml'])->assertCreated();
    }

    public function test_brand_without_a_category_stays_usable_until_it_is_assigned(): void
    {
        $legacy = DB::table('brands')->insertGetId(['name' => 'Old Brand', 'status' => 'Active', 'workspace_id' => $this->fixtureWorkspace]);
        $this->product($legacy, 'Snacks')->assertCreated();
    }
}
