<?php

namespace App\Http\Controllers;

use App\Services\InventoryRules;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class ProductController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        InventoryRules::authorize($request);
        $validated = $this->validateProduct($request);
        try {
            $product = DB::transaction(function () use ($validated, $request): array {
                InventoryRules::lockActor($request);
                // Both automatic and manual registrations serialize on this existing row.
                $sequence = DB::table('inventory_sequences')->where('name', 'products')->lockForUpdate()->first();
                $this->validateVariant($validated);
                $this->rejectExistingProduct($validated);
                $latest = max((int) $sequence->lastValue, (int) DB::table('products')->max('id'));
                $id = isset($validated['id']) ? (int) $validated['id'] : $latest + 1;
                if ($id > 2147483647) {
                    throw ValidationException::withMessages(['id' => 'No more Stock IDs are available.']);
                }
                if (DB::table('products')->where('id', $id)->exists()) {
                    throw ValidationException::withMessages(['id' => 'Stock ID already exists.']);
                }
                $product = $this->productValues($validated) + [
                    'created_at' => now()->format('Y-m-d H:i:s.u'), 'id' => $id, 'parentId' => null, 'variantLabel' => '',
                    'barcodeStatus' => empty($validated['barcode']) ? 'Pending receiving' : 'Scanned', 'archivedAt' => null, 'archivedBy' => null,
                ];
                $product['registrationQuantity'] = 0;
                DB::table('products')->insert(\App\Services\WorkspaceWrite::owned($product));
                InventoryRules::audit($request->user()->name, 'Registered item', (string) $id, null, json_encode($product));
                DB::table('inventory_sequences')->where('name', 'products')->update(['lastValue' => max($latest, $id)]);

                return $product;
            }, 3);
        } catch (QueryException $exception) {
            $this->handleDuplicate($exception);
        }

        return response()->json(['message' => 'Product registered.', 'product' => $product], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        InventoryRules::authorize($request);
        abort_unless(ctype_digit($id), 404, 'Product not found.');
        $current = \App\Services\WorkspaceRead::table('products')->where('id', $id)->first();
        abort_unless($current, 404, 'Product not found.');
        foreach (['manufacturer', 'brandId', 'subcategoryId', 'size', 'sizeUnit', 'minStock', 'description', 'barcode', 'status', 'supplierId', 'unitPrice'] as $field) {
            if (! $request->exists($field)) $request->merge([$field => $current->{$field}]);
        }
        $validated = $this->validateProduct($request, (int) $id, $current);
        try {
            $product = DB::transaction(function () use ($validated, $id, $request): object {
                InventoryRules::lockActor($request);
                DB::table('inventory_sequences')->where('name', 'products')->lockForUpdate()->first();
                $existing = \App\Services\WorkspaceRead::table('products')->where('id', $id)->lockForUpdate()->first();
                abort_unless($existing, 404, 'Product not found.');
                if ($existing->barcodeStatus === 'Pending receiving' && $validated['barcode'] !== $existing->barcode) {
                    throw ValidationException::withMessages(['barcode' => 'Register the barcode after receiving the product.']);
                }
                if (isset($validated['id']) && (int) $validated['id'] !== (int) $id) {
                    throw ValidationException::withMessages(['id' => 'Stock ID cannot be changed.']);
                }
                if (isset($validated['stock']) && $validated['stock'] !== (int) $existing->stock) {
                    throw ValidationException::withMessages(['stock' => 'Stock is changed only by receiving or outgoing transactions.']);
                }
                $validated['stock'] = (int) $existing->stock;
                $values = $this->productValues($validated);
                // A blank price on edit keeps the current price; registration starts unpriced until stock is received.
                $values['price'] = $validated['price'] ?? $existing->price;
                foreach (['manufacturer', 'brandId', 'subcategoryId', 'size', 'sizeUnit', 'minStock', 'parentId', 'variantLabel'] as $field) {
                    if (! array_key_exists($field, $validated)) {
                        $values[$field] = $existing->{$field};
                    }
                }
                $this->validateVariant($values, (int) $id);
                // Only an identity change is checked, so older duplicate records can still be repriced.
                if ($this->identity($existing) !== $this->identity((object) $values)) {
                    $this->rejectExistingProduct($values, (int) $id);
                }
                if ($values['subcategoryId'] && ! \App\Services\WorkspaceRead::table('subcategories')->where('id', $values['subcategoryId'])->where('category', $values['category'])->exists()) {
                    throw ValidationException::withMessages(['subcategoryId' => 'Choose a subcategory belonging to the selected category.']);
                }
                if (($existing->stock > 0 || \App\Services\WorkspaceRead::table('inventory_batches')->where('productId', $id)->exists()) && $values['stockUnit'] !== $existing->stockUnit) {
                    throw ValidationException::withMessages(['stockUnit' => 'Cannot change the inventory unit after inventory history exists.']);
                }
                $priceChanged = (float) $existing->price !== (float) $values['price'] || (float) $existing->unitPrice !== (float) $values['unitPrice'];
                if ($priceChanged && ! trim((string) $request->input('reason'))) {
                    throw ValidationException::withMessages(['reason' => 'A reason is required for price changes.']);
                }
                $values['cost'] = $existing->cost;
                \App\Services\WorkspaceRead::table('products')->where('id', $id)->update($values);
                foreach (['price', 'unitPrice'] as $field) {
                    if ((float) $existing->{$field} !== (float) $values[$field]) {
                        DB::table('field_version_history')->insert(\App\Services\WorkspaceWrite::owned([
                            'field' => $field, 'record' => $existing->name, 'oldValue' => $existing->{$field}, 'newValue' => $values[$field],
                            'user' => $request->user()->name, 'ts' => now(), 'reason' => $request->input('reason'),
                        ]));
                    }
                }
                InventoryRules::audit($request->user()->name, 'Updated item', (string) $id, json_encode($existing), json_encode($values));

                return \App\Services\WorkspaceRead::table('products')->where('id', $id)->first();
            }, 3);
        } catch (QueryException $exception) {
            $this->handleDuplicate($exception);
        }

        return response()->json(['message' => 'Product updated.', 'product' => $product]);
    }

    public function inventorySettings(Request $request, string $id): JsonResponse
    {
        InventoryRules::authorize($request);
        $data = $request->validate(['minStock' => ['required', 'integer', 'min:0', 'max:2147483647']]);
        return DB::transaction(function () use ($request, $id, $data) {
            InventoryRules::lockActor($request);
            $product = \App\Services\WorkspaceRead::table('products')->where('id', $id)->lockForUpdate()->first();
            abort_unless($product, 404);
            \App\Services\WorkspaceRead::table('products')->where('id', $id)->update($data);
            InventoryRules::audit($request->user()->name, 'Updated minimum stock', $id, json_encode(['minStock' => $product->minStock]), json_encode($data));
            return response()->json(['message' => 'Minimum stock saved.']);
        }, 3);
    }

    public function assignBarcode(Request $request, string $id): JsonResponse
    {
        InventoryRules::authorize($request);
        abort_unless(ctype_digit($id), 404);
        if (is_string($request->input('barcode'))) $request->merge(['barcode' => trim($request->input('barcode'))]);
        $data = $request->validate([
            'barcode' => ['required', 'string', 'max:80', Rule::unique('products', 'barcode')->ignore($id)->where(fn ($query) => \App\Services\WorkspaceWrite::scopeValidation($query))],
            'receiptId' => ['required', 'string', 'max:120'],
            'price' => ['sometimes', 'numeric', 'decimal:0,2', 'gt:0', 'max:99999999.99'],
        ]);
        // The selling price is optional here; it can be set later in Inventory.
        try {
            $product = DB::transaction(function () use ($request, $id, $data) {
            InventoryRules::lockActor($request);
            $product = \App\Services\WorkspaceRead::table('products')->where('id', $id)->lockForUpdate()->first();
            abort_unless($product, 404);
            if ($product->barcode) throw ValidationException::withMessages(['barcode' => 'This product already has a barcode.']);
            $received = \App\Services\WorkspaceRead::table('receiving_record_lines as l')
                ->join('receiving_records as r', 'r.id', '=', 'l.receivingId')
                ->where('l.productId', $id)->where('r.id', $data['receiptId'])->where('l.deliveredQty', '>', 0)->exists();
            if (! $received) throw ValidationException::withMessages(['receiptId' => 'Select a posted receipt containing this product.']);
            $barcode = trim($data['barcode']);
            $price = $data['price'] ?? $product->price;
            \App\Services\WorkspaceRead::table('products')->where('id', $id)->update(['barcode' => $barcode, 'barcodeStatus' => 'Scanned', 'price' => $price]);
            InventoryRules::audit($request->user()->name, 'Assigned barcode after receiving', $id, json_encode(['price' => $product->price]), json_encode(['receiptId' => $data['receiptId'], 'barcode' => $barcode, 'price' => $price]));
            return \App\Services\WorkspaceRead::table('products')->where('id', $id)->first();
            }, 3);
        } catch (QueryException $exception) {
            $this->handleDuplicate($exception);
        }
        return response()->json(['message' => 'Barcode assigned.', 'product' => $product]);
    }

    /** Sets the selling price of one batch. Stock is sold first-in-first-out, so each batch is priced on its own. */
    public function updateBatchPrice(Request $request, string $id): JsonResponse
    {
        InventoryRules::authorize($request);
        abort_unless(ctype_digit($id), 404);
        $data = $request->validate([
            'price' => ['required', 'numeric', 'decimal:0,2', 'gt:0', 'max:99999999.99'],
            'reason' => ['required', 'string', 'max:500'],
        ]);
        return DB::transaction(function () use ($request, $id, $data) {
            InventoryRules::lockActor($request);
            $batch = \App\Services\WorkspaceRead::table('inventory_batches')->where('id', $id)->lockForUpdate()->first();
            abort_unless($batch, 404);
            \App\Services\WorkspaceRead::table('inventory_batches')->where('id', $id)->update(['sellingPrice' => $data['price']]);
            InventoryRules::audit($request->user()->name, 'Changed batch selling price', (string) $batch->productId,
                json_encode(['batch' => $batch->id, 'sellingPrice' => $batch->sellingPrice]), json_encode(['batch' => $batch->id, 'sellingPrice' => $data['price'], 'reason' => trim($data['reason'])]));
            return response()->json(['message' => 'Batch selling price saved.']);
        }, 3);
    }

    /** Registers the unique barcode of ONE received unit; the product goes on sale once every received unit has one. */
    public function registerUnitBarcode(Request $request, string $id): JsonResponse
    {
        InventoryRules::authorize($request);
        abort_unless(ctype_digit($id), 404);
        if (is_string($request->input('barcode'))) $request->merge(['barcode' => trim($request->input('barcode'))]);
        $data = $request->validate([
            'barcode' => ['required', 'string', 'max:80'],
            'receiptId' => ['required', 'string', 'max:120'],
            'price' => ['sometimes', 'nullable', 'numeric', 'decimal:0,2', 'gt:0', 'max:99999999.99'],
        ]);
        $barcode = $data['barcode'];
        $result = DB::transaction(function () use ($request, $id, $data, $barcode) {
            InventoryRules::lockActor($request);
            $product = \App\Services\WorkspaceRead::table('products')->where('id', $id)->lockForUpdate()->first();
            abort_unless($product, 404);
            if ($product->barcodeStatus !== 'Pending receiving') throw ValidationException::withMessages(['barcode' => 'All units of this item already have barcodes.']);
            $expected = (int) \App\Services\WorkspaceRead::table('receiving_record_lines as l')
                ->join('receiving_records as r', 'r.id', '=', 'l.receivingId')
                ->where('l.productId', $id)->where('r.id', $data['receiptId'])->sum('l.deliveredQty');
            if ($expected < 1) throw ValidationException::withMessages(['receiptId' => 'Select a posted receipt containing this product.']);
            $units = \App\Services\WorkspaceRead::table('product_unit_barcodes');
            $taken = (clone $units)->whereRaw('lower(barcode) = ?', [mb_strtolower($barcode)])->exists()
                || \App\Services\WorkspaceRead::table('products')->whereRaw('lower(barcode) = ?', [mb_strtolower($barcode)])->exists();
            if ($taken) throw ValidationException::withMessages(['barcode' => 'This barcode is already used by another item. Every unit needs its own unique barcode.']);
            $count = (clone $units)->where('productId', $id)->where('receiptId', $data['receiptId'])->count();
            if ($count >= $expected) throw ValidationException::withMessages(['barcode' => 'Every received unit already has a barcode.']);
            DB::table('product_unit_barcodes')->insert(\App\Services\WorkspaceWrite::owned([
                'productId' => $id, 'receiptId' => $data['receiptId'], 'barcode' => $barcode, 'status' => 'In Stock', 'created_at' => now(),
            ]));
            $count++;
            $update = [];
            if (isset($data['price'])) $update['price'] = $data['price'];
            if ($count >= $expected) $update += ['barcode' => $barcode, 'barcodeStatus' => 'Scanned'];
            if ($update) \App\Services\WorkspaceRead::table('products')->where('id', $id)->update($update);
            InventoryRules::audit($request->user()->name, 'Registered unit barcode', $id, null, json_encode(['receiptId' => $data['receiptId'], 'barcode' => $barcode, 'registered' => $count, 'received' => $expected]));
            return ['registered' => $count, 'expected' => $expected, 'complete' => $count >= $expected];
        }, 3);
        return response()->json($result + ['message' => $result['complete'] ? 'All units registered.' : 'Unit barcode registered.']);
    }

    private function identity(object $product): array
    {
        $normalize = fn ($value) => mb_strtolower(preg_replace('/\s+/u', ' ', trim((string) $value)));

        return [(int) $product->brandId, (int) $product->parentId, (float) $product->size, $normalize($product->name),
            $normalize($product->variantLabel), $normalize($product->sizeUnit), $normalize($product->stockUnit)];
    }

    private function rejectExistingProduct(array $values, ?int $ignoreId = null): void
    {
        $normalize = fn ($value) => mb_strtolower(preg_replace('/\s+/u', ' ', trim((string) $value)));
        $candidates = \App\Services\WorkspaceRead::table('products')->where('brandId', $values['brandId'] ?? null)
            ->where('parentId', $values['parentId'] ?? null)
            ->where('size', $values['size'] ?? null)
            ->when($ignoreId, fn ($query) => $query->where('id', '!=', $ignoreId))->get(['id', 'name', 'sizeUnit', 'stockUnit', 'status', 'variantLabel']);
        foreach ($candidates as $product) {
            if ($normalize($product->name) === $normalize($values['name'])
                && $normalize($product->variantLabel) === $normalize($values['variantLabel'] ?? '')
                && $normalize($product->sizeUnit) === $normalize($values['sizeUnit'] ?? '')
                && $normalize($product->stockUnit) === $normalize($values['stockUnit'])) {
                throw ValidationException::withMessages(['name' => 'This product already exists in inventory (Stock ID '.$product->id.'). Use the existing product to receive stock or edit its details.']);
            }
        }
    }

    private function validateProduct(Request $request, ?int $id = null, ?object $current = null): array
    {
        // Required at registration. An edit cannot demand what an older or imported record never had.
        $requiredUnlessNeverSet = fn (string $field) => $current && blank($current->{$field}) ? 'nullable' : 'required';
        foreach (['name', 'barcode', 'stockUnit', 'purchaseUnit', 'sizeUnit'] as $field) {
            if (is_string($request->input($field))) {
                $request->merge([$field => trim($request->input($field))]);
            }
        }
        $validated = $request->validate([
            'id' => ['nullable', 'integer', 'min:1', 'max:2147483647', Rule::unique('products', 'id')->ignore($id)],
            'name' => ['required', 'string', 'max:160'],
            'manufacturer'=>['nullable','string','max:160'],
            'parentId' => ['nullable', 'integer', Rule::exists('products', 'id')->where(fn ($query) => \App\Services\WorkspaceWrite::scopeValidation($query))],
            'variantLabel' => ['required_with:parentId', 'nullable', 'string', 'max:80'],
            'category' => ['required', 'string', Rule::exists('categories', 'name')->where('status', 'Active')->whereNull('archivedAt')->where(fn ($query) => \App\Services\WorkspaceWrite::scopeValidation($query))],
            'vatClass' => ['nullable', Rule::in(['VATable', 'VAT-Exempt', 'Zero-Rated'])],
            'price' => ['nullable', 'numeric', 'decimal:0,2', 'gt:0', 'max:99999999.99'],
            // Not asked at registration; purchasing and receiving record the unit cost.
            'unitPrice' => ['sometimes', 'nullable', ...array_diff(InventoryRules::moneyRules(), ['required'])],
            'stock' => ['sometimes', 'integer', 'min:0', $id === null ? 'max:0' : 'max:2147483647'],
            'brandId' => [$requiredUnlessNeverSet('brandId'), 'integer', Rule::exists('brands', 'id')->where('status', 'Active')->where(fn ($query) => \App\Services\WorkspaceWrite::scopeValidation($query))],
            'subcategoryId' => ['nullable', 'integer', Rule::exists('subcategories', 'id')->where('category', $request->input('category'))->where('status', 'Active')->where(fn ($query) => \App\Services\WorkspaceWrite::scopeValidation($query))],
            'size' => [$requiredUnlessNeverSet('size'), 'numeric', 'gt:0', 'max:999999999', 'decimal:0,3'],
            'sizeUnit' => [$requiredUnlessNeverSet('sizeUnit'), 'string', 'max:20', 'regex:/^[^\x00-\x1F\x7F]+$/u'],
            'minStock' => ['sometimes', 'integer', 'min:0', 'max:2147483647'],
            'barcode' => ['nullable', 'string', 'max:80', Rule::unique('products', 'barcode')->ignore($id)->where(fn ($query) => \App\Services\WorkspaceWrite::scopeValidation($query))],
            'description' => ['nullable', 'string', 'max:2000'],
            'supplierId' => ['nullable', 'integer', Rule::exists('suppliers', 'id')->where('status', 'Active')->whereNull('archivedAt')->where(fn ($query) => \App\Services\WorkspaceWrite::scopeValidation($query))],
            'batch' => ['nullable', 'string', 'max:40'],
            'lot' => ['nullable', 'string', 'max:40'],
            'expiry' => ['nullable', 'date_format:Y-m-d'],
            'purchaseUnit' => ['required', 'string', 'max:40'],
            'stockUnit' => ['required', 'string', 'max:40'],
            'conversionFactor' => ['required', 'numeric', 'decimal:0,2', 'gt:0', 'max:99999999.99'],
            'status' => ['nullable', Rule::in(['Active', 'Inactive'])],
            'reason' => [Rule::requiredIf($id !== null), 'nullable', 'string', 'max:255'],
        ], [
            'id.unique' => 'Stock ID already exists.', 'barcode.unique' => 'Barcode already exists.',
            'category.exists' => 'Select an active category.', 'supplierId.exists' => 'Select an active supplier.',
            'price.gt' => 'Selling price must be greater than zero.',
            'stock.integer' => 'Quantity must be a whole number.', 'stock.min' => 'Quantity must not be negative.',
        ]);
        // A brand that belongs to a category can only be used with that category. Unchanged older records are left alone.
        $brandChanged = ! $current || (int) ($current->brandId ?? 0) !== (int) ($validated['brandId'] ?? 0) || (string) ($current->category ?? '') !== (string) $validated['category'];
        if ($brandChanged && ! empty($validated['brandId'])) {
            $brand = \App\Services\WorkspaceRead::table('brands')->where('id', $validated['brandId'])->first();
            if ($brand && filled($brand->category) && $brand->category !== $validated['category']) {
                throw ValidationException::withMessages(['brandId' => 'This brand belongs to '.$brand->category.'. Choose a brand for '.$validated['category'].'.']);
            }
            if ($brand && ! empty($brand->subcategoryId) && ! empty($validated['subcategoryId']) && (int) $brand->subcategoryId !== (int) $validated['subcategoryId']) {
                throw ValidationException::withMessages(['brandId' => 'This brand belongs to a different subcategory.']);
            }
        }
        $validated['stock'] = isset($validated['stock']) ? (int) $validated['stock'] : null;
        $validated['vatClass'] = $validated['vatClass'] ?? 'VAT-Exempt';
        // Current stock may differ from the initial registration quantity after movements.
        // Update computes cost from the locked original record instead.
        $validated['cost'] = 0;

        return $validated;
    }

    private function productValues(array $validated): array
    {
        return [
            'manufacturer'=>filled($validated['manufacturer'] ?? null)?trim($validated['manufacturer']):null,
            'description' => $validated['description'] ?? null,
            'name' => $validated['name'], 'category' => $validated['category'], 'vatClass' => $validated['vatClass'],
            'parentId' => $validated['parentId'] ?? null, 'variantLabel' => trim($validated['variantLabel'] ?? ''),
            'price' => $validated['price'] ?? 0, 'unitPrice' => $validated['unitPrice'] ?? null, 'cost' => $validated['cost'],
            'stock' => $validated['stock'] ?? 0,
            'brandId' => $validated['brandId'] ?? null, 'subcategoryId' => $validated['subcategoryId'] ?? null,
            'size' => $validated['size'] ?? null, 'sizeUnit' => $validated['sizeUnit'] ?? null, 'minStock' => $validated['minStock'] ?? 0, 'unit' => trim($validated['stockUnit']), 'status' => $validated['status'] ?? 'Active',
            'batch' => $validated['batch'] ?? '', 'lot' => $validated['lot'] ?? '', 'expiry' => $validated['expiry'] ?? null,
            'barcode' => $validated['barcode'] ?? null, 'supplierId' => $validated['supplierId'] ?? null,
            'purchaseUnit' => trim($validated['purchaseUnit']), 'stockUnit' => trim($validated['stockUnit']),
            'conversionFactor' => $validated['conversionFactor'],
        ];
    }

    private function validateVariant(array $values, ?int $id = null): void
    {
        $parentId = $values['parentId'] ?? null;
        $label = trim($values['variantLabel'] ?? '');
        if (!$parentId) {
            if ($id && \App\Services\WorkspaceRead::table('products')->where('parentId', $id)->where('category', '!=', $values['category'])->exists()) {
                throw ValidationException::withMessages(['category' => 'A parent product and its variants must remain in the same category.']);
            }
            if ($label !== '') {
                throw ValidationException::withMessages(['parentId' => 'Select a parent product for this variant.']);
            }
            return;
        }
        $parent = InventoryRules::product((int) $parentId, 'parentId');
        if ($parentId == $id || $parent->parentId || $parent->category !== $values['category'] || !$label
            || ($id && \App\Services\WorkspaceRead::table('products')->where('parentId', $id)->exists())) {
            throw ValidationException::withMessages(['parentId' => 'Choose an active main product in the same category and enter a variant label. Nested or circular variants are not allowed.']);
        }
        if (\App\Services\WorkspaceRead::table('products')->where('parentId', $parentId)->when($id, fn ($q) => $q->where('id', '!=', $id))
            ->whereRaw('LOWER(TRIM(variantLabel)) = ?', [mb_strtolower($label)])->exists()) {
            throw ValidationException::withMessages(['variantLabel' => 'This variant already exists under the selected product.']);
        }
    }

    private function handleDuplicate(QueryException $exception): never
    {
        if (in_array($exception->getCode(), ['23000', '23505'], true)) {
            $barcode = str_contains(strtolower($exception->getMessage()), 'barcode');
            throw ValidationException::withMessages([$barcode ? 'barcode' : 'id' => $barcode ? 'Barcode already exists.' : 'Stock ID already exists.']);
        }
        throw $exception;
    }
}
