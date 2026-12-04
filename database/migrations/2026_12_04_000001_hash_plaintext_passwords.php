<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

return new class extends Migration
{
    public function up(): void
    {
        foreach (DB::table('users')->get(['role', 'id', 'password']) as $user) {
            if (is_string($user->password) && $user->password !== '' && password_get_info($user->password)['algo'] === null) {
                DB::table('users')->where('role', $user->role)->where('id', $user->id)->where('password', $user->password)
                    ->update(['password' => Hash::make($user->password)]);
            }
        }
    }

    public function down(): void
    {
        // Hashing cannot be reversed.
    }
};
