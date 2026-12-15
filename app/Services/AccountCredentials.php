<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

class AccountCredentials
{
    public static function issue(User $user): void
    {
        DB::transaction(function () use ($user) {
            $user = User::where('email', $user->email)->lockForUpdate()->firstOrFail();
            abort_unless($user->isActive() && $user->must_change_password, 422, 'This account does not need setup credentials.');
            $password = self::temporaryPassword();
            $user->forceFill(['password' => Hash::make($password), 'temporary_password_expires_at' => now()->addHours(24), 'credential_version' => (int) $user->credential_version + 1, 'remember_token' => Str::random(60)])->save();
            DB::table('password_reset_challenges')->where('email', $user->email)->delete();
            DB::table('login_otps')->where('email', $user->email)->whereNull('used_at')->update(['used_at' => now()]);
            \App\Support\BrandedMail::send($user->email, 'KITA account setup', ['title' => 'Welcome to', 'accent' => 'KITA', 'label' => 'Account ready', 'heading' => 'Your temporary password', 'intro' => 'An administrator created your KITA account. Sign in with these credentials, then choose your own password.', 'credentials' => ['Username' => $user->username ?: $user->email, 'Sign-in email' => $user->email, 'Temporary password' => $password], 'expires' => '24 hours', 'button' => ['label' => 'Sign in to KITA', 'url' => url('/')], 'note' => 'You must change this password on your first login. These credentials expire in 24 hours.']);
        });
    }

    /** Short, easy to type: 8 characters, no look-alikes (0/O, 1/l/I). It expires in 24 hours and must be changed at first login. */
    public static function temporaryPassword(int $length = 8): string
    {
        $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
        $max = strlen($alphabet) - 1;
        $password = '';
        for ($i = 0; $i < $length; $i++) $password .= $alphabet[random_int(0, $max)];

        return $password;
    }
}
