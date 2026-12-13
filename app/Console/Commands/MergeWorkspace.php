<?php
namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/** Puts a Manager and the Cashiers of that Manager into the Admin's own store, so the Admin has one store only. */
class MergeWorkspace extends Command
{
    protected $signature = 'workspace:merge {admin} {manager} {--apply}';
    protected $description = 'Move a Manager and their Cashiers into the Admin workspace and remove the Admin access to the Manager workspace';

    public function handle(): int
    {
        $admin = User::where('email', $this->argument('admin'))->firstOrFail();
        $manager = User::where('email', $this->argument('manager'))->firstOrFail();
        if ($admin->normalizedRole() !== 'admin' || $manager->normalizedRole() !== 'manager') {
            $this->error('The first account must be an Admin and the second a Manager.');
            return self::FAILURE;
        }
        $target = (int) $admin->workspace_id;
        $old = (int) $manager->workspace_id;
        // The Admin may currently have the old store selected; the Admin's own store is the one created for the Admin.
        $own = DB::table('workspace_memberships')->where('user_id', $admin->id)->where('user_role', 'admin')->where('active', true)
            ->where('workspace_id', '!=', $old)->orderBy('workspace_id')->value('workspace_id');
        if ($old === $target || !$own) { $target = $old === $target ? (int) $own : $target; }
        if (!$target || !$old || $target === $old) { $this->error('Nothing to merge: the Manager already uses the Admin store.'); return self::FAILURE; }
        $cashiers = User::where('workspace_id', $old)->whereRaw('LOWER(role) = ?', ['cashier'])->get();
        $others = User::where('workspace_id', $old)->whereRaw('LOWER(role) NOT IN (?, ?)', ['manager', 'cashier'])->get();
        $this->line(sprintf('Manager %s and %d cashier(s) move from workspace %d to workspace %d.', $manager->email, $cashiers->count(), $old, $target));
        foreach ($cashiers as $c) $this->line('  cashier: '.$c->email);
        foreach ($others as $o) $this->line('  stays: '.$o->email.' ('.$o->role.')');
        $this->line('Admin access to workspace '.$old.' will be removed; the Admin keeps workspace '.$target.' as the only store.');
        if (!$this->option('apply')) { $this->info('Preview only. Nothing changed. Add --apply.'); return self::SUCCESS; }
        DB::transaction(function () use ($admin, $manager, $cashiers, $old, $target) {
            foreach ([$manager, ...$cashiers->all()] as $user) {
                DB::table('workspace_memberships')->where('workspace_id', $old)->where('user_id', $user->id)->where('user_role', $user->normalizedRole())->delete();
                DB::table('workspace_memberships')->updateOrInsert(['workspace_id' => $target, 'user_id' => $user->id, 'user_role' => $user->normalizedRole()],
                    ['active' => true, 'can_manage_accounts' => $user->normalizedRole() !== 'cashier', 'created_at' => now(), 'updated_at' => now()]);
                DB::table('users')->where('id', $user->id)->where('role', $user->role)->update(['workspace_id' => $target]);
            }
            DB::table('workspace_memberships')->where('workspace_id', $old)->where('user_id', $admin->id)->where('user_role', 'admin')->delete();
            DB::table('users')->where('id', $admin->id)->where('role', $admin->role)->update(['workspace_id' => $target]);
        });
        $this->info('Done. Workspace '.$old.' has no accounts now.');
        return self::SUCCESS;
    }
}
