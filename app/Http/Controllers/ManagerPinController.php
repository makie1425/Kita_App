<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\ValidationException;

class ManagerPinController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        abort_unless($request->user() && strtolower($request->user()->role) === 'manager', 403);
        $data = $request->validate(['pin' => ['required', 'digits:4', 'confirmed'], 'current_pin' => ['nullable', 'digits:4']]);
        $user = User::where('email', $request->user()->email)->whereRaw('LOWER(role) = ?', ['manager'])->firstOrFail();
        if ($user->approval_pin && ! $user->verifyApprovalPin($data['current_pin'] ?? '')) {
            throw ValidationException::withMessages(['current_pin' => 'The current PIN is incorrect.']);
        }
        DB::table('users')->where('email', $user->email)->whereRaw('LOWER(role) = ?', ['manager'])->update(['approval_pin' => Hash::make($data['pin'])]);

        return response()->json(['message' => 'Manager approval PIN saved.']);
    }

    private function resetKey(User $user): string
    {
        return 'manager-pin-reset:'.$user->id;
    }

    private function manager(Request $request): User
    {
        abort_unless($request->user() && strtolower($request->user()->role) === 'manager', 403);

        return User::where('email', $request->user()->email)->whereRaw('LOWER(role) = ?', ['manager'])->firstOrFail();
    }

    public function sendResetCode(Request $request): JsonResponse
    {
        $user = $this->manager($request);
        $code = (string) random_int(100000, 999999);
        Cache::put($this->resetKey($user), ['hash' => Hash::make($code), 'attempts' => 0], now()->addMinutes(5));
        try {
            Mail::raw('Your KITA approval PIN reset code is '.$code.'. It expires in 5 minutes. If you did not request it, ignore this email.', fn ($m) => $m->to($user->email)->subject('Your KITA PIN reset code'));
        } catch (\Throwable $e) {
            Cache::forget($this->resetKey($user));
            \Illuminate\Support\Facades\Log::error('Manager PIN reset code delivery failed.');
            abort(503, 'Unable to send the reset code. Check email delivery and try again.');
        }
        [$name, $domain] = array_pad(explode('@', (string) $user->email, 2), 2, '');
        $response = ['message' => 'Code sent to '.substr($name, 0, 1).'***@'.$domain.'.'];
        if (app()->environment('testing')) {
            $response['test_code'] = $code;
        }

        return response()->json($response);
    }

    public function resetWithCode(Request $request): JsonResponse
    {
        $user = $this->manager($request);
        $data = $request->validate(['code' => ['required', 'digits:6'], 'pin' => ['required', 'digits:4', 'confirmed']]);
        $entry = Cache::get($this->resetKey($user));
        if (! $entry) {
            throw ValidationException::withMessages(['code' => 'The code expired or was not requested. Request a new code.']);
        }
        if (($entry['attempts'] ?? 0) >= 5) {
            Cache::forget($this->resetKey($user));
            throw ValidationException::withMessages(['code' => 'Too many incorrect codes. Request a new code.']);
        }
        if (! Hash::check($data['code'], $entry['hash'])) {
            $entry['attempts'] = ($entry['attempts'] ?? 0) + 1;
            Cache::put($this->resetKey($user), $entry, now()->addMinutes(5));
            throw ValidationException::withMessages(['code' => 'That code is incorrect.']);
        }
        Cache::forget($this->resetKey($user));
        DB::table('users')->where('id', $user->id)->update(['approval_pin' => Hash::make($data['pin'])]);
        DB::table('audit_logs')->insert(['ts' => now(), 'user' => $user->name, 'action' => 'Reset manager approval PIN by email code', 'record' => 'Account manager:'.$user->id, 'workspace_id' => $user->workspace_id]);
        try {
            Mail::raw('Your KITA manager approval PIN was changed. If you did not do this, contact your administrator immediately.', fn ($m) => $m->to($user->email)->subject('KITA approval PIN changed'));
        } catch (\Throwable $e) {
        }

        return response()->json(['message' => 'Manager approval PIN updated.']);
    }
}
