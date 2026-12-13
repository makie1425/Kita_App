<?php

namespace App\Http\Middleware;

use App\Services\Permission;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsurePermission
{
    public function handle(Request $request, Closure $next, string $module): Response
    {
        $user = $request->user();
        abort_unless($user, 401);
        abort_unless(Permission::allows($user->role, $module, $user->workspace_id ? (int) $user->workspace_id : null), 403, 'Your role does not have access to '.(Permission::MODULES[$module][0] ?? $module).'. Contact the Super Admin.');

        return $next($request);
    }
}
