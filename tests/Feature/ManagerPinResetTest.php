<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class ManagerPinResetTest extends TestCase
{
    use RefreshDatabase;

    private function manager(): User
    {
        return User::factory()->create(['role' => 'manager', 'approval_pin' => '1234']);
    }

    public function test_manager_can_reset_forgotten_pin_with_emailed_code(): void
    {
        Mail::fake();
        $manager = $this->manager();
        $code = $this->actingAs($manager)->postJson('/manager/approval-pin/code')->assertOk()->json('test_code');

        $this->actingAs($manager)->postJson('/manager/approval-pin/reset', ['code' => $code, 'pin' => '4321', 'pin_confirmation' => '4321'])
            ->assertOk();
        $this->assertTrue(Hash::check('4321', $manager->fresh()->approval_pin));
        $this->assertDatabaseHas('audit_logs', ['action' => 'Reset manager approval PIN by email code']);

        $this->actingAs($manager)->postJson('/manager/approval-pin/reset', ['code' => $code, 'pin' => '1111', 'pin_confirmation' => '1111'])
            ->assertUnprocessable();
        $this->assertTrue(Hash::check('4321', $manager->fresh()->approval_pin));
    }

    public function test_wrong_code_is_rejected_and_locks_after_five_attempts(): void
    {
        Mail::fake();
        $manager = $this->manager();
        $code = $this->actingAs($manager)->postJson('/manager/approval-pin/code')->json('test_code');
        $wrong = $code === '000000' ? '111111' : '000000';

        for ($i = 0; $i < 5; $i++) {
            $this->actingAs($manager)->postJson('/manager/approval-pin/reset', ['code' => $wrong, 'pin' => '4321', 'pin_confirmation' => '4321'])
                ->assertUnprocessable()->assertJsonValidationErrors('code');
        }
        $this->actingAs($manager)->postJson('/manager/approval-pin/reset', ['code' => $code, 'pin' => '4321', 'pin_confirmation' => '4321'])
            ->assertUnprocessable();
        $this->assertTrue(Hash::check('1234', $manager->fresh()->approval_pin));
    }

    public function test_reset_requires_a_requested_unexpired_code_and_manager_role(): void
    {
        $manager = $this->manager();
        $this->actingAs($manager)->postJson('/manager/approval-pin/reset', ['code' => '123456', 'pin' => '4321', 'pin_confirmation' => '4321'])
            ->assertUnprocessable();

        $cashier = User::factory()->create(['role' => 'cashier']);
        $this->actingAs($cashier)->postJson('/manager/approval-pin/code')->assertForbidden();
        $this->postJson('/manager/approval-pin/reset', ['code' => '123456', 'pin' => '4321', 'pin_confirmation' => '4321'])->assertForbidden();
    }

    public function test_code_expires(): void
    {
        Mail::fake();
        $manager = $this->manager();
        $code = $this->actingAs($manager)->postJson('/manager/approval-pin/code')->json('test_code');
        Cache::forget('manager-pin-reset:'.$manager->id);
        $this->actingAs($manager)->postJson('/manager/approval-pin/reset', ['code' => $code, 'pin' => '4321', 'pin_confirmation' => '4321'])
            ->assertUnprocessable();
    }
}
