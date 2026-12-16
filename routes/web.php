<?php

use App\Http\Controllers\AccountController;
use App\Http\Controllers\BackupController;
use App\Http\Controllers\CategoryController;
use App\Http\Controllers\KitaDataController;
use App\Http\Controllers\ManagerPinController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\OperationsController;
use App\Http\Controllers\OtpLoginController;
use App\Http\Controllers\PayMongoController;
use App\Http\Controllers\ProductController;
use App\Http\Controllers\ProductMasterController;
use App\Http\Controllers\PurchasingController;
use App\Http\Controllers\ReportController;
use App\Http\Controllers\SuperAdminDashboardController;
use App\Http\Controllers\TransactionController;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('kita');
});

Route::middleware('role:super_admin')->prefix('api/backups')->group(function () {
    Route::get('/', [BackupController::class, 'index']);
    Route::post('/', [BackupController::class, 'store'])->middleware('throttle:3,1');
    Route::patch('/settings', [BackupController::class, 'update'])->middleware('throttle:10,1');
    Route::get('/{id}/download', [BackupController::class, 'download']);
});
Route::get('/api/super-admin/audit', [SuperAdminDashboardController::class,'audit'])->middleware('role:super_admin');
Route::get('/api/role-permissions', [\App\Http\Controllers\RolePermissionController::class,'index'])->middleware('role:super_admin');
Route::patch('/api/role-permissions', [\App\Http\Controllers\RolePermissionController::class,'update'])->middleware(['role:super_admin','throttle:30,1']);

Route::get('/api/kita-data', KitaDataController::class)->middleware('role:cashier,manager,admin,super_admin')->name('kita.data');
Route::get('/api/inventory/availability', \App\Http\Controllers\InventoryAvailabilityController::class)->middleware('role:cashier,manager,admin');
Route::post('/api/price-overrides/authorize', [\App\Http\Controllers\ManagerWorkflowController::class, 'authorizeOverride'])->middleware('role:cashier,manager');
Route::post('/api/price-overrides/decline', [\App\Http\Controllers\ManagerWorkflowController::class, 'declineOverride'])->middleware('role:cashier,manager');
Route::middleware('role:manager,admin')->group(function () {
    Route::post('/api/promotions', [\App\Http\Controllers\ManagerWorkflowController::class, 'promotion'])->middleware('permission:promotions');
    Route::post('/api/promotions/{id}/end', [\App\Http\Controllers\ManagerWorkflowController::class, 'endPromotion'])->whereNumber('id')->middleware('permission:promotions');
    Route::patch('/api/inventory/expiry-settings', [\App\Http\Controllers\ManagerWorkflowController::class, 'expirySettings']);
    Route::get('/api/inventory/recall-trace', [\App\Http\Controllers\ManagerWorkflowController::class, 'trace']);
    Route::post('/api/receipts/{id}/supplier-contacts', [\App\Http\Controllers\ManagerWorkflowController::class, 'contact']);
});
Route::middleware('role:cashier,manager')->prefix('api/cashier-shifts')->group(function () {
    Route::get('/current', [\App\Http\Controllers\CashierShiftController::class, 'current']);
    Route::post('/', [\App\Http\Controllers\CashierShiftController::class, 'open']);
    Route::post('/movement', [\App\Http\Controllers\CashierShiftController::class, 'move']);
    Route::post('/close', [\App\Http\Controllers\CashierShiftController::class, 'close']);
    Route::get('/history', [\App\Http\Controllers\CashierShiftController::class, 'history']);
    Route::get('/{id}/report', [\App\Http\Controllers\CashierShiftController::class, 'report'])->whereNumber('id');
});
Route::get('/api/cashier-dashboard', \App\Http\Controllers\CashierDashboardController::class)->middleware('role:cashier,manager');
Route::middleware('role:cashier,manager')->group(function () {
    Route::get('/api/transactions/{uuid}', [TransactionController::class, 'show']);
    Route::post('/api/transactions', [TransactionController::class, 'store'])->name('transactions.store')->middleware('permission:checkout');
    Route::patch('/api/transactions/{uuid}', [TransactionController::class, 'updateStatus'])->name('transactions.status')->middleware('permission:refunds');
    Route::post('/api/payments/paymongo/checkout', [PayMongoController::class, 'createCheckout'])->name('paymongo.checkout')->middleware('permission:checkout');
    Route::post('/api/payments/paymongo/{uuid}/verify', [PayMongoController::class, 'verifyCheckout']);
    Route::post('/api/payments/paymongo/{uuid}/cancel', [PayMongoController::class, 'cancelCheckout']);
});
Route::middleware('role:manager,admin')->group(function () {
    Route::get('/reports/data', ReportController::class)->middleware('permission:analytics');
    Route::get('/api/audit-logs', \App\Http\Controllers\AuditLogController::class);
    Route::post('/api/inventory/adjustments', [OperationsController::class, 'storeAdjustment'])->name('adjustments.store')->middleware('permission:inventory_adjustments');
    Route::post('/api/purchase-requests', [OperationsController::class, 'storeRequest'])->name('purchase-requests.store')->middleware('permission:item_requests');
    Route::post('/api/purchase-orders/{id}/items', [OperationsController::class, 'addPurchaseOrderItems'])->middleware('permission:purchase_orders');
    Route::patch('/api/inventory-batches/{id}/price', \App\Http\Controllers\BatchPriceController::class)->whereNumber('id');
    Route::post('/api/products', [ProductController::class, 'store'])->name('products.store');
    Route::patch('/api/products/{id}', [ProductController::class, 'update']);
    Route::patch('/api/products/{id}/inventory-settings', [ProductController::class, 'inventorySettings']);
    Route::post('/api/products/{id}/barcode', [ProductController::class, 'assignBarcode']);
    Route::post('/api/products/{id}/unit-barcodes', [ProductController::class, 'registerUnitBarcode']);
    Route::post('/api/categories', [CategoryController::class, 'store']);
    Route::post('/api/product-units', [\App\Http\Controllers\ProductUnitController::class, 'store']);
    Route::patch('/api/categories/{name}', [CategoryController::class, 'update']);
});
Route::middleware('role:manager,admin,super_admin')->group(function () {
    Route::get('/api/accounts', [AccountController::class, 'index']);
    Route::post('/api/accounts', [AccountController::class, 'store']);
    Route::patch('/api/accounts/{role}/{id}', [AccountController::class, 'update']);
});
Route::middleware('role:admin')->group(function () {
    Route::patch('/api/inventory/adjustments/{id}', [OperationsController::class, 'updateAdjustment'])->name('adjustments.status')->middleware('permission:inventory_adjustments');
    Route::patch('/api/purchase-requests/{id}', [OperationsController::class, 'updateRequest'])->name('purchase-requests.status')->middleware('permission:item_requests');
});
Route::post('/api/payments/paymongo/webhook', [PayMongoController::class, 'webhook'])->name('paymongo.webhook');
Route::view('/payment/success', 'payment-success')->name('payment.success');
Route::view('/payment/cancelled', 'payment-cancelled')->name('payment.cancelled');

Route::post('/login', [OtpLoginController::class, 'login'])->middleware('guest')->name('login');
Route::get('/auth/session', function (\Illuminate\Http\Request $request) {
    if (!$request->user()) return response()->json(['message'=>'Please sign in again.'],401)->header('Cache-Control','private, no-store');
    return response()->json(['active'=>true])->header('Cache-Control','private, no-store');
});
Route::get('/auth/csrf-token', function () {
    return response()->json(['csrf_token' => csrf_token()])->header('Cache-Control', 'private, no-store');
})->middleware('throttle:30,1');
Route::post('/otp/request', [OtpLoginController::class, 'request'])->middleware(['guest','throttle:3,1,otp-request'])->name('otp.request');
Route::post('/otp/verify', [OtpLoginController::class, 'verify'])->middleware(['guest','throttle:10,1,otp-verify'])->name('otp.verify');
Route::post('/logout', [OtpLoginController::class, 'logout'])->middleware('auth')->name('logout');

Route::post('/manager/approval-pin', [ManagerPinController::class, 'store'])->middleware(['role:manager', 'throttle:5,1']);
Route::post('/manager/approval-pin/code', [ManagerPinController::class, 'sendResetCode'])->middleware(['role:manager', 'throttle:3,60']);
Route::post('/manager/approval-pin/reset', [ManagerPinController::class, 'resetWithCode'])->middleware(['role:manager', 'throttle:10,1']);

Route::get('/api/super-admin/dashboard', SuperAdminDashboardController::class)->middleware('role:super_admin');
Route::get('/api/super-admin/errors/{id}', [SuperAdminDashboardController::class, 'detail'])->whereNumber('id')->middleware('role:super_admin');
Route::patch('/api/super-admin/errors/{id}', [SuperAdminDashboardController::class, 'update'])->whereNumber('id')->middleware(['role:super_admin','throttle:30,1']);

Route::middleware('role:manager,admin')->group(function () {
    Route::get('/api/purchasing', [PurchasingController::class, 'index']);
    Route::post('/api/suppliers', [PurchasingController::class, 'supplier']);
    Route::patch('/api/suppliers/{id}', [PurchasingController::class, 'supplier'])->whereNumber('id');
    Route::get('/api/suppliers/{id}/stock-movement', \App\Http\Controllers\SupplierMovementController::class)->whereNumber('id');
    Route::get('/purchase-orders/{id}/order', [PurchasingController::class, 'supplierOrder']);
    Route::get('/receipts/{id}/report', [PurchasingController::class, 'receiptReport']);
    Route::get('/purchase-orders/{id}/report', [PurchasingController::class, 'report']);
});
Route::post('/api/purchase-orders/{id}/receive', [PurchasingController::class, 'receive'])->middleware(['role:manager','permission:receiving']);

Route::middleware('role:cashier,manager,admin,super_admin')->group(function () {
    Route::get('/api/notifications', [NotificationController::class, 'index']);
    Route::patch('/api/notifications/read-all', [NotificationController::class, 'readAll']);
    Route::patch('/api/notifications/{id}/read', [NotificationController::class, 'read']);
});

Route::middleware('role:manager,admin')->group(function () {
    Route::post('/api/product-master/subcategories/populate', [ProductMasterController::class, 'populateSubcategories']);
    Route::post('/api/product-master/brands/populate', [ProductMasterController::class, 'populateBrands']);
    Route::post('/api/product-master/{kind}', [ProductMasterController::class, 'save'])->whereIn('kind', ['brands', 'subcategories']);
    Route::patch('/api/product-master/{kind}/{id}', [ProductMasterController::class, 'save'])->whereIn('kind', ['brands', 'subcategories'])->whereNumber('id');
    Route::get('/api/inventory-history', [ProductMasterController::class, 'inventory']);
    Route::get('/inventory/batches/{id}/print', \App\Http\Controllers\BatchReportController::class)->whereNumber('id');
});

Route::middleware('role:manager,admin')->prefix('api/inventory/workflows')->group(function () {
    Route::post('/archive', [\App\Http\Controllers\InventoryWorkflowController::class, 'archive']);
    Route::get('/', [\App\Http\Controllers\InventoryWorkflowController::class, 'index']);
    Route::post('/events', [\App\Http\Controllers\InventoryWorkflowController::class, 'event']);
    Route::post('/counts', [\App\Http\Controllers\InventoryWorkflowController::class, 'start']);
    Route::post('/counts/{id}', [\App\Http\Controllers\InventoryWorkflowController::class, 'close'])->whereNumber('id');
});

Route::post('/api/purchase-orders/{id}/carryovers', [PurchasingController::class, 'carryover'])->middleware(['auth','role:manager','permission:receiving']);
Route::post('/api/receiving-carryovers/{id}/release', [PurchasingController::class, 'releaseCarryover'])->middleware(['auth','role:manager','permission:receiving']);

Route::middleware('role:manager,admin')->group(function () {
    Route::post('/api/purchase-orders/{id}/follow-up', [\App\Http\Controllers\PurchasingWorkflowController::class, 'followUp'])->middleware('permission:purchase_orders');
    Route::patch('/api/purchase-orders/{id}/plan', [\App\Http\Controllers\PurchasingWorkflowController::class, 'plan'])->middleware('permission:purchase_orders');
    Route::get('/api/supplier-accounts', [\App\Http\Controllers\PurchasingWorkflowController::class, 'accounts']);
});
Route::middleware('role:admin')->group(function () {
    Route::post('/api/receipts/{id}/settlements', [\App\Http\Controllers\PurchasingWorkflowController::class, 'settlement']);
    Route::post('/api/supplier-settlements/{id}/void', [\App\Http\Controllers\PurchasingWorkflowController::class, 'voidSettlement'])->whereNumber('id');
});

Route::post('/api/purchase-orders/{id}/cancel-remainder', [\App\Http\Controllers\PurchasingWorkflowController::class, 'cancelRemainder'])->middleware(['role:admin','permission:purchase_orders']);

Route::post('/api/purchase-orders/{id}/budget-requests', [\App\Services\PurchaseBudget::class, 'request'])->middleware(['auth','role:manager','permission:purchase_orders']);
Route::patch('/api/purchase-budget-requests/{id}', [\App\Services\PurchaseBudget::class, 'review'])->middleware(['auth','role:admin','permission:approvals']);

Route::post('/api/receiving-deliveries', [\App\Services\ReceivingDelivery::class, 'store'])->middleware(['auth','role:manager','permission:receiving']);

Route::post('/api/stock-receipts', [\App\Services\StockReceiptWorkflow::class, 'submit'])->middleware(['auth','role:manager','permission:receiving']);
Route::patch('/api/stock-receipts/{id}/review', [\App\Services\StockReceiptWorkflow::class, 'review'])->middleware(['auth','role:admin','permission:approvals']);
Route::post('/api/stock-receipts/{id}/post', [\App\Services\StockReceiptWorkflow::class, 'post'])->middleware(['auth','role:manager','permission:receiving']);
Route::get('/stock-receipts/{id}/report', [\App\Services\StockReceiptWorkflow::class, 'report'])->middleware(['auth','role:manager,admin']);

Route::get('/password/setup', [\App\Http\Controllers\PasswordSetupController::class,'page'])->middleware('auth');
Route::post('/password/setup', [\App\Http\Controllers\PasswordSetupController::class,'save'])->middleware(['auth','throttle:5,1']);
Route::get('/password/recovery', [\App\Http\Controllers\PasswordSetupController::class,'page']);
Route::post('/password/recovery', [\App\Http\Controllers\PasswordSetupController::class,'save'])->middleware('throttle:5,1');
Route::post('/password/code', [\App\Http\Controllers\PasswordSetupController::class,'requestCode'])->middleware('throttle:5,1');
Route::post('/password/resend', [\App\Http\Controllers\PasswordSetupController::class,'resend'])->middleware('throttle:3,1');

Route::post('/api/accounts/{role}/{id}/resend-setup', [AccountController::class,'resendSetup'])->middleware(['role:manager,admin,super_admin','throttle:3,1']);

Route::post('/api/accounts/{role}/{id}/send-reset', [AccountController::class,'sendReset'])->middleware(['role:manager,admin,super_admin','throttle:3,1']);

Route::post('/password/verify', [\App\Http\Controllers\PasswordSetupController::class,'verifyCode'])->middleware('throttle:5,1');

Route::get('/api/workspaces', [\App\Http\Controllers\WorkspaceController::class,'index'])->middleware('role:manager,admin,super_admin');
Route::post('/api/workspaces/select', [\App\Http\Controllers\WorkspaceController::class,'select'])->middleware('role:admin,super_admin');
