<?php
namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/** Deletes a store that has no accounts, with everything recorded in it. */
class RemoveWorkspace extends Command
{
    protected $signature = 'workspace:remove {id} {--apply}';
    protected $description = 'Delete a workspace that no account uses, together with its records';

    public function handle(): int
    {
        $id = (int) $this->argument('id');
        $workspace = DB::table('workspaces')->where('id', $id)->first();
        if (!$workspace) { $this->error('Workspace '.$id.' does not exist.'); return self::FAILURE; }
        $users = DB::table('users')->where('workspace_id', $id)->pluck('email');
        $members = DB::table('workspace_memberships')->where('workspace_id', $id)->get();
        $this->line('Workspace '.$id.': '.$workspace->name);
        $this->line('  accounts using it: '.($users->isEmpty() ? 'none' : $users->implode(', ')));
        $this->line('  memberships: '.$members->count());
        if ($users->isNotEmpty() || $members->isNotEmpty()) { $this->error('Refusing: accounts still use this workspace. Move or remove them first.'); return self::FAILURE; }
        $rows = 0;
        foreach (LoadDemoData::TABLES as $table) {
            $count = DB::table($table)->where('workspace_id', $id)->count();
            if ($count) { $this->line("  {$table}: {$count}"); $rows += $count; }
        }
        if (!$this->option('apply')) { $this->info('Preview only. Nothing changed. Add --apply to delete '.$rows.' record(s) and the workspace.'); return self::SUCCESS; }
        DB::transaction(function () use ($id) {
            $uuids = DB::table('transactions')->where('workspace_id', $id)->pluck('uuid');
            foreach ($uuids->chunk(500) as $chunk) DB::table('transaction_numbers')->whereIn('transaction_uuid', $chunk)->delete();
            foreach (LoadDemoData::TABLES as $table) DB::table($table)->where('workspace_id', $id)->delete();
            DB::table('workspaces')->where('id', $id)->delete();
        });
        $this->info('Workspace '.$id.' removed.');
        return self::SUCCESS;
    }
}
