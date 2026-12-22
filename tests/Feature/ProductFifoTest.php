<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\FifoInventory;
use App\Services\StockMovement;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class ProductFifoTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Concerns\UsesWorkspaceFixtures;

    private User $manager;

    private User $admin;

    private int $product;

    private array $input;

    protected function setUp(): void
    {
        parent::setUp();
        $this->manager = User::factory()->create(['role' => 'manager']);
        $this->admin = User::factory()->create(['role' => 'admin']);
        $this->assignWorkspace($this->manager, $this->admin);
        $this->actingAs($this->manager);
        $this->postJson('/api/cashier-shifts', ['openingCash'=>100] + $this->shiftApproval())->assertCreated();
        $this->postJson('/api/categories', ['name' => 'Beverages', 'classification' => 'Non-Perishable'])->assertCreated();
        $brand = $this->postJson('/api/product-master/brands', ['name' => 'Coca-Cola', 'status' => 'Active', 'category' => 'Beverages'])->assertOk()->json('record.id');
        $sub = $this->postJson('/api/product-master/subcategories', ['name' => 'Soft Drinks', 'category' => 'Beverages', 'status' => 'Active'])->assertOk()->json('record.id');
        $supplier = $this->postJson('/api/suppliers', ['name' => 'Beverage Supplier'])->assertCreated()->json('supplier.id');
        $this->input = ['manufacturer'=>'Example Manufacturer','status'=>'Active','name' => 'Coke', 'brandId' => $brand, 'subcategoryId' => $sub, 'category' => 'Beverages', 'size' => 1, 'sizeUnit' => 'Liter',
            'stockUnit' => 'Bottle', 'purchaseUnit' => 'Bottle', 'conversionFactor' => 1, 'barcode' => 'COKE-1L', 'price' => 80, 'unitPrice' => 55, 'supplierId' => $supplier, 'minStock' => 10];
        $this->product = $this->postJson('/api/products', $this->input)->assertCreated()->assertJsonPath('product.stock', 0)->json('product.id');
    }

    public function test_registration_defers_supplier_and_minimum_stock_and_edits_preserve_them(): void
    {
        $input = array_diff_key($this->input, array_flip(['supplierId', 'minStock', 'manufacturer', 'barcode']));
        $input['name'] = 'Simplified product';
        $id = $this->postJson('/api/products', $input)->assertCreated()
            ->assertJsonPath('product.supplierId', null)->assertJsonPath('product.minStock', 0)
            ->assertJsonPath('product.manufacturer', null)->json('product.id');
        $this->patchJson('/api/products/'.$id.'/inventory-settings', ['minStock' => -1])->assertUnprocessable();
        $this->patchJson('/api/products/'.$id.'/inventory-settings', ['minStock' => 12])->assertOk();
        $this->assertDatabaseHas('products', ['id' => $id, 'minStock' => 12, 'stock' => 0]);
        $edit = array_diff_key($this->input, array_flip(['supplierId', 'minStock']));
        $edit['reason'] = 'Correct description';
        $edit['description'] = 'Updated description';
        $this->patchJson('/api/products/'.$this->product, $edit)->assertOk()
            ->assertJsonPath('product.supplierId', $this->input['supplierId'])->assertJsonPath('product.minStock', 10);
        $cashier = User::factory()->create(['role' => 'cashier']);
        $this->assignMember($cashier);
        $this->actingAs($cashier)->patchJson('/api/products/'.$id.'/inventory-settings', ['minStock' => 1])->assertForbidden();
    }

    public function test_price_can_be_changed_on_a_product_that_never_had_a_brand_or_size(): void
    {
        DB::table('products')->where('id', $this->product)->update(['brandId' => null, 'size' => null, 'sizeUnit' => null]);
        $product = (array) DB::table('products')->where('id', $this->product)->first();

        $this->patchJson('/api/products/'.$this->product, array_replace($product, ['price' => 90, 'reason' => 'New price']))
            ->assertOk()->assertJsonPath('product.brandId', null)->assertJsonPath('product.size', null);
        $this->assertDatabaseHas('products', ['id' => $this->product, 'price' => 90]);
    }

    public function test_edit_cannot_clear_a_brand_or_size_and_registration_still_requires_them(): void
    {
        $blank = ['brandId' => null, 'size' => null, 'sizeUnit' => null];

        $this->patchJson('/api/products/'.$this->product, array_replace($this->input, $blank, ['reason' => 'Clear']))
            ->assertUnprocessable()->assertJsonValidationErrors(array_keys($blank));
        $this->postJson('/api/products', array_replace($this->input, $blank, ['name' => 'No brand', 'barcode' => 'NO-BRAND']))
            ->assertUnprocessable()->assertJsonValidationErrors(array_keys($blank));
    }

    public function test_brand_requires_category_and_accepts_optional_matching_subcategory(): void
    {
        $base = ['name' => 'New brand', 'status' => 'Active'];
        $this->postJson('/api/product-master/brands', $base)->assertUnprocessable()->assertJsonValidationErrors('category');
        $this->postJson('/api/product-master/brands', $base + ['category' => 'Unknown'])->assertUnprocessable()->assertJsonValidationErrors('category');
        $brand = $this->postJson('/api/product-master/brands', $base + ['category' => 'Beverages'])->assertOk()->assertJsonPath('record.category', 'Beverages')->assertJsonPath('record.subcategoryId', null)->json('record.id');
        $this->patchJson('/api/product-master/brands/'.$brand, $base + ['category' => 'Beverages', 'subcategoryId' => $this->input['subcategoryId']])->assertOk()->assertJsonPath('record.subcategoryId', $this->input['subcategoryId']);
        $this->postJson('/api/categories', ['name' => 'Other', 'classification' => 'Non-Perishable'])->assertCreated();
        $this->patchJson('/api/product-master/brands/'.$brand, $base + ['category' => 'Other', 'subcategoryId' => $this->input['subcategoryId']])->assertUnprocessable()->assertJsonValidationErrors('subcategoryId');
        $this->patchJson('/api/categories/Beverages', ['name' => 'Drinks'])->assertUnprocessable();
        $this->assertDatabaseHas('brands', ['id' => $brand, 'category' => 'Beverages', 'subcategoryId' => $this->input['subcategoryId']]);
        $this->patchJson('/api/product-master/brands/'.$brand, $base + ['category' => 'Beverages', 'subcategoryId' => null])->assertOk()->assertJsonPath('record.subcategoryId', null);
    }

    public function test_subcategory_creation_requires_an_existing_main_category(): void
    {
        foreach ([null, '', 'Unknown category'] as $category) {
            $this->postJson('/api/product-master/subcategories', ['name' => 'New subcategory', 'category' => $category, 'status' => 'Active'])
                ->assertUnprocessable()->assertJsonValidationErrors('category');
        }
        $this->assertDatabaseMissing('subcategories', ['name' => 'New subcategory']);
    }

    public function test_subcategory_is_optional_on_creation_and_can_be_cleared_on_edit(): void
    {
        $payload = array_replace($this->input, ['name' => 'Without subcategory', 'barcode' => 'NO-SUB']);
        unset($payload['subcategoryId']);
        $this->postJson('/api/products', $payload)->assertCreated()->assertJsonPath('product.subcategoryId', null);
        $payload = array_replace($this->input, ['subcategoryId' => null, 'reason' => 'Remove optional subcategory']);
        $this->patchJson('/api/products/'.$this->product, $payload)->assertOk()->assertJsonPath('product.subcategoryId', null);
        $this->assertDatabaseHas('products', ['id' => $this->product, 'category' => 'Beverages', 'brandId' => $this->input['brandId'], 'subcategoryId' => null]);
    }

    public function test_product_can_be_registered_without_barcode_and_barcode_requires_receiving(): void
    {
        $input = array_diff_key($this->input, array_flip(['barcode', 'status']));
        $input['name'] = 'Printer paper';
        $input['description'] = 'White bond paper for office printing';
        $input['stockUnit'] = 'Ream';
        $input['purchaseUnit'] = 'Ream';
        $id = $this->postJson('/api/products', $input)->assertCreated()
            ->assertJsonPath('product.barcode', null)
            ->assertJsonPath('product.status', 'Active')
            ->assertJsonPath('product.description', $input['description'])
            ->json('product.id');
        $this->postJson('/api/products/'.$id.'/barcode', ['barcode' => 'PAPER-REAM', 'receiptId' => 'UNKNOWN'])
            ->assertUnprocessable()->assertJsonValidationErrors('receiptId');
        $this->assertDatabaseHas('products', ['id' => $id, 'barcode' => null, 'description' => $input['description']]);
        $catalog = collect($this->getJson('/api/kita-data')->assertOk()->json('PRODUCTS'))->firstWhere('id', $id);
        $this->assertSame($input['description'], $catalog['description']);
    }

    public function test_received_product_requires_barcode_before_cashier_can_see_or_sell_it(): void
    {
        $input = array_diff_key($this->input, array_flip(['barcode']));
        $input['name'] = 'Awaiting barcode';
        $id = $this->postJson('/api/products', $input)->assertCreated()->json('product.id');
        $this->patchJson('/api/products/'.$id, array_replace($input, ['barcode' => 'BYPASS-RECEIPT', 'reason' => 'Correction']))->assertUnprocessable()->assertJsonValidationErrors('barcode');
        $po = $this->receive(2, 55, null, $id);
        $receiptId = DB::table('receiving_records')->where('poId', $po)->value('id');

        $catalog = collect($this->getJson('/api/kita-data')->assertOk()->json('PRODUCTS'))->firstWhere('id', $id);
        $this->assertSame(2, $catalog['stockOnHand']);
        $this->assertSame(0, $catalog['sellableStock']);
        $this->postJson('/api/transactions', ['uuid' => 'UNREGISTERED-SALE', 'items' => [['productId' => $id, 'qty' => 1]], 'paymentMode' => 'Cash', 'tendered' => 80])->assertUnprocessable();

        $cashier = User::factory()->create(['role' => 'cashier']);
        $this->assignMember($cashier);
        $this->actingAs($cashier);
        $this->assertNull(collect($this->getJson('/api/kita-data')->assertOk()->json('PRODUCTS'))->firstWhere('id', $id));
        $this->actingAs($this->manager)->postJson('/api/products/'.$id.'/barcode', ['barcode' => 'AWAITING-2', 'receiptId' => $receiptId, 'price' => 0])->assertUnprocessable()->assertJsonValidationErrors('price');
        $this->assertDatabaseHas('products', ['id' => $id, 'barcode' => null]);
        $this->actingAs($this->manager)->postJson('/api/products/'.$id.'/barcode', ['barcode' => 'AWAITING-2', 'receiptId' => $receiptId, 'price' => 75])->assertOk();
        $this->assertDatabaseHas('products', ['id' => $id, 'barcode' => 'AWAITING-2', 'price' => 75]);
        $this->actingAs($cashier);
        $this->assertNotNull(collect($this->getJson('/api/kita-data')->assertOk()->json('PRODUCTS'))->firstWhere('id', $id));
        $this->postJson('/api/cashier-shifts', ['openingCash' => 100] + $this->shiftApproval())->assertCreated();
        $this->postJson('/api/transactions', ['uuid' => 'REGISTERED-SALE', 'items' => [['productId' => $id, 'qty' => 1]], 'paymentMode' => 'Cash', 'tendered' => 80])->assertCreated();
    }

    public function test_every_received_unit_has_its_own_barcode_and_is_sold_once(): void
    {
        $input = array_diff_key($this->input, array_flip(['barcode']));
        $input['name'] = 'Unit by unit';
        $id = $this->postJson('/api/products', $input)->assertCreated()->json('product.id');
        $po = $this->receive(2, 55, null, $id);
        $receiptId = DB::table('receiving_records')->where('poId', $po)->value('id');
        $url = '/api/products/'.$id.'/unit-barcodes';

        $this->postJson($url, ['barcode' => 'UNIT-A', 'receiptId' => $receiptId])->assertUnprocessable()->assertJsonValidationErrors('price');
        $this->postJson($url, ['barcode' => 'UNIT-A', 'receiptId' => $receiptId, 'price' => 75])->assertOk()->assertJsonPath('registered', 1)->assertJsonPath('complete', false);
        $this->postJson($url, ['barcode' => 'unit-a', 'receiptId' => $receiptId])->assertUnprocessable()->assertJsonValidationErrors('barcode');
        $this->assertDatabaseHas('products', ['id' => $id, 'barcode' => null, 'barcodeStatus' => 'Pending receiving']);
        $this->postJson($url, ['barcode' => 'UNIT-B', 'receiptId' => $receiptId])->assertOk()->assertJsonPath('complete', true);
        $this->assertDatabaseHas('products', ['id' => $id, 'barcodeStatus' => 'Scanned']);
        $this->assertEquals(75, DB::table('inventory_batches')->where('productId', $id)->value('sellingPrice'));
        $this->postJson($url, ['barcode' => 'UNIT-C', 'receiptId' => $receiptId])->assertUnprocessable();
        $this->assertSame(2, DB::table('product_unit_barcodes')->where('productId', $id)->count());
        $units = collect($this->getJson('/api/kita-data')->assertOk()->json('UNIT_BARCODES'))->where('productId', $id);
        $this->assertSame(['UNIT-A', 'UNIT-B'], $units->pluck('barcode')->all());

        $this->postJson('/api/transactions', ['uuid' => 'UNIT-SALE-1', 'items' => [['productId' => $id, 'qty' => 1, 'unitBarcodes' => ['UNIT-A']]], 'paymentMode' => 'Cash', 'tendered' => 80])->assertCreated();
        $this->assertDatabaseHas('product_unit_barcodes', ['barcode' => 'UNIT-A', 'status' => 'Sold', 'transaction_uuid' => 'UNIT-SALE-1']);
        $this->assertDatabaseHas('product_unit_barcodes', ['barcode' => 'UNIT-B', 'status' => 'In Stock']);
        $this->postJson('/api/transactions', ['uuid' => 'UNIT-SALE-2', 'items' => [['productId' => $id, 'qty' => 1, 'unitBarcodes' => ['UNIT-A']]], 'paymentMode' => 'Cash', 'tendered' => 80])->assertUnprocessable();
    }

    public function test_a_new_delivery_of_a_registered_item_needs_its_own_barcodes_and_is_held_back(): void
    {
        $input = array_diff_key($this->input, array_flip(['barcode']));
        $input['name'] = 'Second delivery';
        $id = $this->postJson('/api/products', $input)->assertCreated()->json('product.id');
        $url = '/api/products/'.$id.'/unit-barcodes';
        $po1 = $this->receive(2, 55, null, $id);
        $r1 = DB::table('receiving_records')->where('poId', $po1)->value('id');
        $this->postJson($url, ['barcode' => 'D1-A', 'receiptId' => $r1, 'price' => 75])->assertOk();
        $this->postJson($url, ['barcode' => 'D1-B', 'receiptId' => $r1])->assertOk()->assertJsonPath('complete', true);
        $this->assertDatabaseHas('products', ['id' => $id, 'barcodeStatus' => 'Scanned']);

        // The next PO of the same, already registered item is held back until its own units are registered.
        $po2 = $this->receive(3, 55, null, $id);
        $r2 = DB::table('receiving_records')->where('poId', $po2)->value('id');
        $this->assertSame(1, DB::table('inventory_batches')->where('productId', $id)->where('receiptId', $r2)->where('barcodePending', true)->count());
        $this->assertSame(0, DB::table('inventory_batches')->where('productId', $id)->where('receiptId', $r1)->where('barcodePending', true)->count());
        $item = collect($this->getJson('/api/kita-data')->assertOk()->json('PRODUCTS'))->firstWhere('id', $id);
        $this->assertSame(2, $item['sellableStock']);
        $this->assertSame(5, $item['stockOnHand']);
        $pending = collect($this->getJson('/api/kita-data')->json('PRODUCT_BATCHES'))->where('barcodePending', 1)->pluck('receiptId')->all();
        $this->assertSame([$r2], array_values($pending));
        // The old units still sell, the held-back ones do not.
        $this->postJson('/api/transactions', ['uuid' => 'HELD-1', 'items' => [['productId' => $id, 'qty' => 3]], 'paymentMode' => 'Cash', 'tendered' => 500])->assertUnprocessable();
        $this->postJson('/api/transactions', ['uuid' => 'HELD-2', 'items' => [['productId' => $id, 'qty' => 2, 'unitBarcodes' => ['D1-A']]], 'paymentMode' => 'Cash', 'tendered' => 500])->assertCreated();

        // The first delivery cannot take a barcode for the second one, and every unit still gets its own.
        $this->postJson($url, ['barcode' => 'D2-A', 'receiptId' => $r2, 'price' => 80])->assertOk()->assertJsonPath('registered', 1);
        $this->postJson($url, ['barcode' => 'D2-B', 'receiptId' => $r2])->assertOk();
        $this->postJson($url, ['barcode' => 'D2-C', 'receiptId' => $r2])->assertOk()->assertJsonPath('complete', true);
        $this->postJson($url, ['barcode' => 'D2-D', 'receiptId' => $r2])->assertUnprocessable();
        $this->assertSame(0, DB::table('inventory_batches')->where('productId', $id)->where('barcodePending', true)->count());
        $item = collect($this->getJson('/api/kita-data')->json('PRODUCTS'))->firstWhere('id', $id);
        $this->assertSame(3, $item['sellableStock']);
    }

    public function test_product_registration_does_not_need_a_unit_cost(): void
    {
        $input = array_diff_key($this->input, array_flip(['unitPrice', 'barcode']));
        $input['name'] = 'No cost yet';
        $id = $this->postJson('/api/products', $input)->assertCreated()->assertJsonPath('product.unitPrice', null)->json('product.id');
        $this->patchJson('/api/products/'.$id, array_replace($input, ['description' => 'Edited', 'reason' => 'Description']))->assertOk();
    }

    public function test_receiving_and_barcode_registration_work_without_a_selling_price(): void
    {
        $input = array_diff_key($this->input, array_flip(['barcode', 'price']));
        $input['name'] = 'Priced later';
        $id = $this->postJson('/api/products', $input)->assertCreated()->json('product.id');
        $po = $this->receive(5, 55, null, $id);
        $receiptId = DB::table('receiving_records')->where('poId', $po)->value('id');

        $this->postJson('/api/products/'.$id.'/barcode', ['barcode' => 'PRICED-LATER', 'receiptId' => $receiptId])->assertOk();
        $this->assertSame(0.0, (float) DB::table('products')->where('id', $id)->value('price'));
        $sale = ['uuid' => 'PRICED-SALE', 'items' => [['productId' => $id, 'qty' => 1]], 'paymentMode' => 'Cash', 'tendered' => 80];
        $this->postJson('/api/transactions', $sale)->assertUnprocessable();

        $product = (array) DB::table('products')->where('id', $id)->first();
        $this->patchJson('/api/products/'.$id, array_replace($product, ['price' => 80, 'reason' => 'First price']))->assertOk();
        $this->postJson('/api/transactions', $sale)->assertCreated();
    }

    public function test_subcategories_and_brands_can_be_renamed_without_losing_product_links(): void
    {
        $this->patchJson('/api/product-master/subcategories/'.$this->input['subcategoryId'], ['name' => 'Soft beverages', 'category' => 'Beverages', 'status' => 'Active'])->assertOk();
        $this->patchJson('/api/product-master/brands/'.$this->input['brandId'], ['name' => 'Renamed brand', 'status' => 'Active'])->assertOk();
        $this->assertDatabaseHas('products', ['id' => $this->product, 'brandId' => $this->input['brandId'], 'subcategoryId' => $this->input['subcategoryId']]);
        $this->assertDatabaseHas('brands', ['id' => $this->input['brandId'], 'name' => 'Renamed brand']);
        $this->assertDatabaseHas('subcategories', ['id' => $this->input['subcategoryId'], 'name' => 'Soft beverages']);
    }

    public function test_existing_product_is_rejected_even_with_a_different_barcode(): void
    {
        $this->postJson('/api/products', array_replace($this->input, ['name' => '  cOkE  ', 'barcode' => 'DUPLICATE']))
            ->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->assertDatabaseCount('products', 1);
        DB::table('products')->where('id', $this->product)->update(['status' => 'Inactive']);
        $this->postJson('/api/products', array_replace($this->input, ['barcode' => 'ARCHIVED-DUPLICATE']))
            ->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->postJson('/api/products', array_replace($this->input, ['size' => 2, 'barcode' => 'COKE-2L']))->assertCreated();
        $this->assertDatabaseCount('products', 2);
    }

    public function test_repeat_delivery_combines_stock_and_reprices_old_and_new_units(): void
    {
        $this->receive(10, 6, 10);
        $this->assertDatabaseHas('products', ['id' => $this->product, 'stock' => 10, 'price' => 10]);
        $this->receive(5, 7, 12);
        $this->assertDatabaseCount('products', 1);
        $this->assertDatabaseHas('products', ['id' => $this->product, 'stock' => 15, 'price' => 12]);
        $this->getJson('/api/inventory-history')->assertOk()->assertJsonCount(1, 'products');
        // This sale spans both deliveries: all 12 units use the new retail price.
        $this->postJson('/api/transactions', ['uuid' => 'COKE-NEW-PRICE', 'items' => [['productId' => $this->product, 'qty' => 12]], 'paymentMode' => 'Cash', 'tendered' => 144])->assertCreated();
        $this->assertDatabaseHas('transaction_lines', ['transaction_uuid' => 'COKE-NEW-PRICE', 'productId' => $this->product, 'qty' => 12, 'unitPrice' => 12, 'lineTotal' => 144]);
        $this->assertDatabaseHas('products', ['id' => $this->product, 'stock' => 3, 'price' => 12]);
        // Delivery costs stay historical even though retail price changes globally.
        $this->assertDatabaseHas('inventory_batches', ['productId' => $this->product, 'unitCost' => 6, 'quantityRemaining' => 0]);
        $this->assertDatabaseHas('inventory_batches', ['productId' => $this->product, 'unitCost' => 7, 'quantityRemaining' => 3]);
    }

    public function test_inventory_ledger_shows_receipt_and_sale_effects_with_item_drilldown(): void
    {
        $po = $this->receive(10, 6, 10);
        $this->postJson('/api/transactions', ['uuid'=>'LEDGER-SALE', 'items'=>[['productId'=>$this->product, 'qty'=>3]], 'paymentMode'=>'Cash', 'tendered'=>30])->assertCreated();
        $this->getJson('/api/inventory-history?productId='.$this->product)->assertOk()
            ->assertJsonPath('movementCount', 2)->assertJsonPath('movements.0.transactionType', 'Sale')
            ->assertJsonPath('movements.0.quantityOut', 3)->assertJsonPath('movements.0.quantityIn', 0)
            ->assertJsonPath('movements.0.quantityBefore', 10)->assertJsonPath('movements.0.quantityAfter', 7)
            ->assertJsonPath('movements.1.transactionType', 'Purchase receipt')->assertJsonPath('movements.1.quantityIn', 10)
            ->assertJsonPath('movements.1.poId', $po)->assertJsonPath('products.0.inventoryValue', 42);
        $this->getJson('/api/inventory-history?movementType=purchase_receiving')->assertOk()->assertJsonCount(1, 'movements')->assertJsonPath('movementCount', 1);
        $this->getJson('/api/inventory-history?movementType=unknown')->assertUnprocessable();
    }

    public function test_inventory_ledger_exposes_its_limit_instead_of_silently_truncating(): void
    {
        $rows = array_fill(0, 501, ['productId'=>$this->product, 'quantityChange'=>0, 'quantityBefore'=>0, 'quantityAfter'=>0, 'referenceType'=>'recall', 'referenceId'=>'TEST-RECALL', 'created_at'=>now()]);
        $this->insertFixture('stock_movements', $rows);
        $this->getJson('/api/inventory-history')->assertOk()->assertJsonPath('movementCount', 501)->assertJsonPath('movementLimit', 500)->assertJsonCount(500, 'movements');
    }

    private function receive(int $qty, float $cost, ?float $retail = null, ?int $productId = null): string
    {
        $productId ??= $this->product;
        $this->actingAs($this->manager);
        $id = $this->postJson('/api/purchase-requests', ['category' => 'Beverages', 'lines' => [['productId' => $productId, 'supplierId' => $this->input['supplierId'], 'qty' => $qty, 'unitCost' => $cost]]])->assertCreated()->json('id');
        $before = DB::table('products')->where('id', $productId)->value('stock');
        $this->actingAs($this->admin)->patchJson('/api/purchase-requests/'.$id, ['action' => 'approved', 'revision' => 0])->assertOk();
        $this->assertEquals($before, DB::table('products')->where('id', $productId)->value('stock'));
        $this->actingAs($this->manager)->postJson('/api/purchase-orders/'.$id.'/receive', ['version' => 0, 'idempotencyKey' => (string) Str::uuid(),
            'receivedDate' => now()->toDateString(), 'lines' => [['productId' => $productId, 'qty' => $qty, 'unitCost' => $cost, 'batchNumber' => 'DELIVERY-'.$qty]]])->assertCreated();
        // Selling price is set in Inventory, not by receiving.
        if ($retail !== null) DB::table('products')->where('id', $productId)->update(['price' => $retail]);

        return $id;
    }

    public function test_each_batch_has_its_own_selling_price_sold_in_fifo_order(): void
    {
        $this->receive(2, 15);
        $this->receive(3, 16);
        $first = DB::table('inventory_batches')->where('productId', $this->product)->orderBy('id')->first();
        $second = DB::table('inventory_batches')->where('productId', $this->product)->orderByDesc('id')->first();
        // Batch prices are declared at registration; there is no endpoint to edit them afterwards.
        $this->patchJson('/api/inventory/batches/'.$first->id.'/selling-price', ['price' => 20, 'reason' => 'x'])->assertStatus(404);
        DB::table('inventory_batches')->where('id', $first->id)->update(['sellingPrice' => 20]);
        DB::table('inventory_batches')->where('id', $second->id)->update(['sellingPrice' => 21]);

        $catalog = fn () => collect($this->getJson('/api/kita-data')->assertOk()->json('PRODUCTS'))->firstWhere('id', $this->product);
        $this->assertEquals(20, $catalog()['price']);
        $this->assertSame(2, $catalog()['priceRunQty']);
        $batches = collect($this->getJson('/api/kita-data')->json('PRODUCT_BATCHES'))->where('productId', $this->product)->values();
        $this->assertEquals([20, 21], $batches->pluck('sellingPrice')->map(fn ($p) => (float) $p)->all());

        $sell = fn (string $uuid, int $qty) => $this->postJson('/api/transactions', ['uuid' => $uuid, 'items' => [['productId' => $this->product, 'qty' => $qty]], 'paymentMode' => 'Cash', 'tendered' => 500]);
        $sell('SPAN', 3)->assertUnprocessable();
        $sell('FIRST', 2)->assertCreated();
        $this->assertEquals(40, DB::table('transactions')->where('uuid', 'FIRST')->value('total'));
        $this->assertEquals(21, $catalog()['price']);
        $sell('SECOND', 1)->assertCreated();
        $this->assertEquals(21, DB::table('transactions')->where('uuid', 'SECOND')->value('total'));
    }

    public function test_stock_is_grouped_into_three_batches_of_fourteen_products_and_108_units(): void
    {
        $this->receive(100, 15);
        $template = (array) DB::table('inventory_batches')->where('productId', $this->product)->first();
        unset($template['id']);
        for ($i = 1; $i < 14; $i++) {
            DB::table('inventory_batches')->insert(array_replace($template, ['productId' => 1000 + $i]));
        }
        // A leftover from the earlier split is merged back first.
        DB::table('inventory_batches')->insert(array_replace($template, ['quantityReceived' => 6, 'quantityRemaining' => 6, 'source' => 'demo_split', 'batchNumber' => 'DEMO-1-2']));
        $total = (int) DB::table('inventory_batches')->sum('quantityRemaining');

        $migration = require database_path('migrations/2026_12_21_000001_group_stock_into_three_batches.php');
        $migration->up();
        $migration->up();

        $this->assertSame($total, (int) DB::table('inventory_batches')->sum('quantityRemaining'));
        $this->assertSame(0, DB::table('inventory_batches')->where('source', 'demo_split')->count());
        foreach (['BATCH-001', 'BATCH-002', 'BATCH-003'] as $name) {
            $rows = DB::table('inventory_batches')->where('batchNumber', $name)->get();
            $this->assertSame(14, $rows->pluck('productId')->unique()->count());
            $this->assertSame(108, (int) $rows->sum('quantityRemaining'));
        }

        (require database_path('migrations/2026_12_22_000001_standard_numbers_for_grouped_batches.php'))->up();
        $numbers = DB::table('inventory_batches')->where('source', 'batch_group')->distinct()->pluck('batchNumber');
        $this->assertCount(3, $numbers);
        foreach ($numbers as $number) $this->assertMatchesRegularExpression('/^BATCH-\d{2}-\d{2}-\d{2}-\d{5}$/', $number);
    }

    public function test_chairperson_full_workflow_two_costs_and_fifo_sale(): void
    {
        $this->assertDatabaseHas('products', ['id' => $this->product, 'stock' => 0, 'brandId' => $this->input['brandId'], 'size' => 1]);
        $this->receive(20, 55);
        $this->assertDatabaseHas('products', ['id' => $this->product, 'stock' => 20]);
        $this->receive(10, 60);
        $this->assertDatabaseHas('products', ['id' => $this->product, 'stock' => 30]);
        $this->postJson('/api/transactions', ['uuid' => 'FIFO-SALE', 'items' => [['productId' => $this->product, 'qty' => 25]], 'paymentMode' => 'Cash', 'tendered' => 2000])->assertCreated();
        $this->assertDatabaseHas('products', ['id' => $this->product, 'stock' => 5]);
        $this->assertDatabaseHas('inventory_batches', ['productId' => $this->product, 'unitCost' => 55, 'quantityRemaining' => 0]);
        $this->assertDatabaseHas('inventory_batches', ['productId' => $this->product, 'unitCost' => 60, 'quantityRemaining' => 5]);
        $this->assertEquals(1400, DB::table('inventory_allocations')->selectRaw('SUM(quantity * unitCost) as total')->value('total'));
        $this->assertDatabaseHas('receiving_record_lines', ['productId' => $this->product, 'unitCost' => 55]);
        $this->assertDatabaseHas('receiving_record_lines', ['productId' => $this->product, 'unitCost' => 60]);
        $this->getJson('/api/inventory-history?brandId='.$this->input['brandId'])->assertOk()->assertJsonCount(2, 'batches');
    }

    public function test_fefo_uses_expiry_then_receipt_order_and_restores_original_cost_layers(): void
    {
        $this->travelTo(\Carbon\Carbon::parse('2026-10-12'));
        DB::transaction(function () {
            FifoInventory::receive($this->product, 3, 10, '2026-01-01', batch: 'Undated oldest');
            FifoInventory::receive($this->product, 3, 20, '2026-01-02', batch: 'Later expiry', expiry: '2027-03-01');
            FifoInventory::receive($this->product, 3, 30, '2026-01-03', batch: 'First expiry older', expiry: '2027-02-01');
            FifoInventory::receive($this->product, 3, 40, '2026-01-04', batch: 'First expiry newer', expiry: '2027-02-01');
            FifoInventory::receive($this->product, 3, 50, '2026-01-05', batch: 'Undated newest');
            FifoInventory::consume($this->product, 11, 'checkout', 'FEFO-SALE');
        });
        $this->assertSame([30, 40, 20, 10], DB::table('inventory_allocations')->orderBy('id')->pluck('unitCost')->map(fn ($cost) => (int) $cost)->all());
        $this->assertDatabaseHas('inventory_batches', ['batchNumber' => 'Undated oldest', 'quantityRemaining' => 1]);
        $this->assertDatabaseHas('inventory_batches', ['batchNumber' => 'Undated newest', 'quantityRemaining' => 3]);
        $this->insertFixture('transactions', ['uuid' => 'FEFO-SALE', 'status' => 'Unused']);
        DB::transaction(fn () => FifoInventory::returnStock($this->product, 4, 'FEFO-SALE'));
        $this->assertDatabaseHas('inventory_batches', ['batchNumber' => 'First expiry older', 'quantityRemaining' => 3]);
        $this->assertDatabaseHas('inventory_batches', ['batchNumber' => 'First expiry newer', 'quantityRemaining' => 1]);
    }

    public function test_new_catalog_entries_sort_before_older_entries_even_with_lower_stock_ids(): void
    {
        $this->travel(1)->seconds();
        $this->postJson('/api/categories', ['name' => 'Z New category', 'classification' => 'Non-Perishable'])->assertCreated();
        $new = array_replace($this->input, ['id' => 900, 'name' => 'Older high ID', 'barcode' => 'OLDER-ID']);
        $this->postJson('/api/products', $new)->assertCreated();
        $this->travel(1)->seconds();
        $new = array_replace($this->input, ['id' => 800, 'name' => 'Latest low ID', 'barcode' => 'LATEST-ID']);
        $this->postJson('/api/products', $new)->assertCreated();
        $this->getJson('/api/kita-data')->assertOk()
            ->assertJsonPath('CATEGORIES.0.name', 'Z New category')
            ->assertJsonPath('PRODUCTS.0.id', 800);
        $this->getJson('/api/inventory-history')->assertOk()->assertJsonPath('products.0.id', 800);
    }

    public function test_receiving_saves_prices_atomically_and_retry_does_not_reprice(): void
    {
        $this->receive(2, 55);
        $id = $this->postJson('/api/purchase-requests', ['category' => 'Beverages', 'lines' => [['productId' => $this->product, 'supplierId' => $this->input['supplierId'], 'qty' => 3]]])->assertCreated()->json('id');
        $this->actingAs($this->admin)->patchJson('/api/purchase-requests/'.$id, ['action' => 'approved', 'revision' => 0])->assertOk();
        $this->actingAs($this->manager);
        $payload = ['version' => 0, 'idempotencyKey' => (string) Str::uuid(), 'receivedDate' => now()->toDateString(),
            'lines' => [['productId' => $this->product, 'qty' => 3, 'unitCost' => 60]]];
        $this->postJson('/api/purchase-orders/'.$id.'/receive', $payload)->assertUnprocessable();
        $this->assertDatabaseHas('products', ['id' => $this->product, 'stock' => 2, 'unitPrice' => 55]);
        $payload['lines'][0]['sellingPrice'] = 85; // Ignored: receiving never prices.
        $this->postJson('/api/purchase-orders/'.$id.'/receive', $payload)->assertUnprocessable();
        $this->postJson('/api/purchase-orders/'.$id.'/budget-requests', ['requestKey'=>(string)Str::uuid(),'version'=>0,'amount'=>15,'reason'=>'Supplier price increased from 55 to 60'])->assertUnprocessable();
        $payload['lines'][0]['unitCost']=50;
        $this->postJson('/api/purchase-orders/'.$id.'/receive', $payload)->assertCreated();
        $this->assertDatabaseHas('products', ['id' => $this->product, 'stock' => 5, 'unitPrice' => 50, 'price' => 80]);
        $this->assertDatabaseHas('inventory_batches', ['productId' => $this->product, 'unitCost' => 55, 'quantityRemaining' => 2]);
        $this->assertDatabaseHas('inventory_batches', ['productId' => $this->product, 'unitCost' => 50, 'quantityRemaining' => 3]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'Unit cost set on receipt', 'record' => (string) $this->product]);
        DB::table('products')->where('id', $this->product)->update(['price' => 90]);
        $this->postJson('/api/purchase-orders/'.$id.'/receive', $payload)->assertOk();
        $this->assertDatabaseHas('products', ['id' => $this->product, 'stock' => 5, 'price' => 90]);
    }

    public function test_registration_and_manual_adjustments_cannot_add_stock(): void
    {
        $this->postJson('/api/products', array_replace($this->input, ['barcode' => 'OTHER', 'stock' => 10]))->assertUnprocessable();
        $this->patchJson('/api/products/'.$this->product, array_replace($this->input, ['stock' => 10]))->assertUnprocessable();
        $this->postJson('/api/inventory/adjustments', ['productId' => $this->product, 'qtyChange' => 10, 'reason' => 'Manual', 'comment' => 'Bypass'])->assertUnprocessable();
        $this->postJson('/api/purchase-requests', ['category' => 'Beverages', 'lines' => [['productId' => 999999, 'qty' => 2]]])->assertUnprocessable();
        $this->assertDatabaseHas('products', ['id' => $this->product, 'stock' => 0]);
    }

    public function test_subcategory_must_belong_to_category_and_master_records_are_restricted(): void
    {
        $this->postJson('/api/categories', ['name' => 'Other', 'classification' => 'Non-Perishable'])->assertCreated();
        $this->postJson('/api/products', array_replace($this->input, ['barcode' => 'WRONG', 'category' => 'Other']))->assertUnprocessable();
        $this->actingAs(User::factory()->create(['role' => 'cashier']))->postJson('/api/product-master/brands', ['name' => 'Denied', 'status' => 'Active'])->assertForbidden();
        $this->getJson('/api/inventory-history')->assertForbidden();
    }

    public function test_reservation_release_restores_original_costs_and_order(): void
    {
        $this->insertFixture('transactions', ['uuid' => 'RESERVE', 'status' => 'Pending Payment']);
        $this->receive(20, 55);
        $this->receive(10, 60);
        DB::transaction(function () {
            DB::table('products')->where('id', $this->product)->update(['stock' => 5]);
            StockMovement::record($this->product, 30, 5, 'payment_reservation', 'RESERVE');
            DB::table('products')->where('id', $this->product)->update(['stock' => 30]);
            StockMovement::record($this->product, 5, 30, 'payment_release', 'RESERVE');
        });
        $this->assertDatabaseHas('inventory_batches', ['unitCost' => 55, 'quantityRemaining' => 20]);
        $this->assertDatabaseHas('inventory_batches', ['unitCost' => 60, 'quantityRemaining' => 10]);
    }

    public function test_cost_changes_never_reprice_existing_batches_and_low_stock_remains_configured(): void
    {
        $this->receive(20, 55);
        $this->patchJson('/api/products/'.$this->product, array_replace($this->input, ['unitPrice' => 70, 'reason' => 'New estimate']))->assertOk();
        $this->assertDatabaseHas('inventory_batches', ['unitCost' => 55, 'quantityRemaining' => 20]);
        $this->assertDatabaseHas('products', ['minStock' => 10, 'stock' => 20]);
    }

    public function test_unrestocked_refund_does_not_restore_wrong_cost_on_next_return(): void
    {
        $this->insertFixture('transactions', ['uuid' => 'RETURN', 'status' => 'Unused']);
        $this->receive(2, 55);
        $this->receive(2, 60);
        DB::transaction(function () {
            FifoInventory::consume($this->product, 4, 'checkout', 'RETURN');
            FifoInventory::returnStock($this->product, 2, 'RETURN', false);
            FifoInventory::returnStock($this->product, 1, 'RETURN', true);
        });
        $this->assertDatabaseHas('inventory_batches', ['unitCost' => 55, 'quantityRemaining' => 0]);
        $this->assertDatabaseHas('inventory_batches', ['unitCost' => 60, 'quantityRemaining' => 1]);
    }

    public function test_category_rename_preserves_product_hierarchy(): void
    {
        DB::table('suppliers')->where('id', $this->input['supplierId'])->update(['category' => 'Beverages']);
        // A category that has products is locked, so its name and everything that points to it stay as they are.
        $this->patchJson('/api/categories/Beverages', ['name' => 'Drinks'])->assertUnprocessable();
        $this->assertDatabaseHas('suppliers', ['id' => $this->input['supplierId'], 'category' => 'Beverages']);
        $this->assertDatabaseHas('products', ['id' => $this->product, 'category' => 'Beverages']);
        $this->assertDatabaseHas('subcategories', ['id' => $this->input['subcategoryId'], 'category' => 'Beverages']);
        $this->postJson('/api/categories', ['name' => 'Supplies', 'classification' => 'Non-Perishable'])->assertCreated();
        $payload = array_replace($this->input, ['category' => 'Supplies']);
        unset($payload['subcategoryId']);
        $this->patchJson('/api/products/'.$this->product, $payload)->assertUnprocessable();
    }

    public function test_negative_cost_and_invalid_expiry_are_rejected_without_stock_changes(): void
    {
        $id = $this->postJson('/api/purchase-requests', ['category' => 'Beverages', 'lines' => [['productId' => $this->product, 'supplierId' => $this->input['supplierId'], 'qty' => 2]]])->assertCreated()->json('id');
        $this->actingAs($this->admin)->patchJson('/api/purchase-requests/'.$id, ['action' => 'approved', 'revision' => 0])->assertOk();
        foreach ([['unitCost' => -1], ['unitCost' => 55, 'expiryDate' => '2000-01-01']] as $invalid) {
            $this->actingAs($this->manager)->postJson('/api/purchase-orders/'.$id.'/receive', ['version' => 0, 'idempotencyKey' => (string) Str::uuid(),
                'receivedDate' => now()->toDateString(), 'lines' => [array_merge(['productId' => $this->product, 'qty' => 2], $invalid)]])->assertUnprocessable();
        }
        $this->assertDatabaseHas('products', ['id' => $this->product, 'stock' => 0]);
        $this->assertDatabaseCount('inventory_batches', 0);
    }

    public function test_report_filters_include_zero_stock_products_and_validate_dates(): void
    {
        $this->getJson('/api/inventory-history?lowStock=1&brandId='.$this->input['brandId'])->assertOk()->assertJsonCount(1, 'products')->assertJsonCount(0, 'batches');
        $this->getJson('/api/inventory-history?category=Other')->assertOk()->assertJsonCount(0, 'products')->assertJsonCount(0, 'movements');
        $this->getJson('/api/inventory-history?from=invalid')->assertUnprocessable();
        $this->getJson('/api/inventory-history?to=2026-10-02')->assertOk();
    }

    public function test_price_edit_preserves_optional_metadata_and_unit_changes_are_blocked_after_receiving(): void
    {
        $this->receive(2, 55);
        $body = $this->input;
        unset($body['brandId'],$body['subcategoryId'],$body['size'],$body['sizeUnit'],$body['minStock']);
        $body['price'] = 85;
        $body['reason'] = 'New selling price';
        $this->patchJson('/api/products/'.$this->product, $body)->assertOk();
        $this->assertDatabaseHas('products', ['id' => $this->product, 'brandId' => $this->input['brandId'], 'minStock' => 10]);
        $this->patchJson('/api/products/'.$this->product, array_replace($body,['stockUnit' => 'Box']))->assertUnprocessable();
    }
    public function test_all_registration_measurement_units_can_be_saved(): void
    {
        foreach (\App\Services\ProductMeasurementUnits::VALUES as $index => $unit) {
            $input = array_merge($this->input, ['name'=>'Unit example '.$index, 'barcode'=>'UNIT-EXAMPLE-'.$index, 'size'=>1.5, 'sizeUnit'=>$unit]);
            $id = $this->postJson('/api/products', $input)->assertCreated()->json('product.id');
            $this->assertDatabaseHas('products', ['id'=>$id, 'sizeUnit'=>$unit]);
        }
        $custom = array_merge($this->input, ['name'=>'Custom measurement', 'barcode'=>'CUSTOM-UNIT', 'sizeUnit'=>'  Gross  ', 'stockUnit'=>'Ream']);
        $this->postJson('/api/products', $custom)->assertCreated()->assertJsonPath('product.sizeUnit', 'Gross')->assertJsonPath('product.stockUnit', 'Ream');
        $input = array_merge($this->input, ['barcode'=>'INVALID-UNIT','sizeUnit'=>str_repeat('x', 21)]);
        $this->postJson('/api/products', $input)->assertUnprocessable()->assertJsonValidationErrors('sizeUnit');
    }

    public function test_registration_rejects_every_blank_required_field(): void
    {
        foreach (['name','brandId','category','size','sizeUnit','stockUnit','minStock'] as $field) {
            $input = array_merge($this->input, ['name'=>'New item', 'barcode'=>'NEW-ITEM', $field=>'']);
            $this->postJson('/api/products', $input)->assertUnprocessable()->assertJsonValidationErrors($field);
        }
        $input = array_merge($this->input, ['name'=>'New item', 'barcode'=>'NEW-ITEM', 'minStock'=>0]);
        $id=$this->postJson('/api/products',$input)->assertCreated()->json('product.id');
        $this->patchJson('/api/products/'.$id,$input)->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->patchJson('/api/products/'.$id,array_merge($input,['reason'=>'Verified details']))->assertOk();
    }


    public function test_edit_cannot_create_a_duplicate_and_selling_price_must_be_positive(): void
    {
        $this->actingAs($this->manager);
        $this->postJson('/api/categories', ['name' => 'Dup', 'classification' => 'Non-Perishable'])->assertCreated();
        $body = ['name' => 'Water', 'category' => 'Dup', 'stock' => 0, 'unitPrice' => 10, 'price' => 20,
            'purchaseUnit' => 'Bottle', 'stockUnit' => 'Bottle', 'conversionFactor' => 1] + $this->catalogFields('Dup');
        $this->postJson('/api/products', $body)->assertCreated();
        $other = $this->postJson('/api/products', ['name' => 'Juice'] + $body)->assertCreated()->json('product.id');

        $this->patchJson('/api/products/'.$other, ['name' => ' WATER ', 'reason' => 'Rename'] + $body)
            ->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->patchJson('/api/products/'.$other, ['name' => 'Juice', 'price' => 25, 'reason' => 'Reprice'] + $body)->assertOk();
        $this->postJson('/api/products', ['name' => 'Free', 'price' => 0] + $body)
            ->assertUnprocessable()->assertJsonValidationErrors('price');
    }
}
