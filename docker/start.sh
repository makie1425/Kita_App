#!/bin/bash
set -Eeuo pipefail
cd /var/www/html

: "${APP_KEY:?Set a stable APP_KEY in the service environment before starting KITA.}"
export PORT="${PORT:-10000}"
if [[ ! "$PORT" =~ ^[0-9]+$ ]] || (( PORT < 1 || PORT > 65535 )); then
    echo 'PORT must be an integer between 1 and 65535.' >&2
    exit 1
fi

mkdir -p storage/app/public storage/app/private storage/logs \
    storage/framework/cache/data storage/framework/sessions storage/framework/views bootstrap/cache
chown -R www-data:www-data storage bootstrap/cache
chmod -R u+rwX,g+rX,o-rwx storage bootstrap/cache
# Copy the runtime mount before dropping privileges; keep the CA outside public storage.
if [[ -n "${MYSQL_ATTR_SSL_CA:-}" ]]; then
    php docker/prepare-mysql-ca.php
    chown www-data:www-data storage/app/private/mysql-ca.pem
    chmod 600 storage/app/private/mysql-ca.pem
    export MYSQL_ATTR_SSL_CA=/var/www/html/storage/app/private/mysql-ca.pem
    gosu www-data test -r "$MYSQL_ATTR_SSL_CA"
fi
# Nginx runs as www-data; the source code remains owned by root.
artisan() { gosu www-data php artisan "$@"; }
artisan config:clear
artisan route:clear
artisan view:clear

if [[ ! -L public/storage ]]; then
    if [[ -e public/storage ]]; then
        echo 'public/storage must be a symlink, not an existing file/directory.' >&2
        exit 1
    fi
    php artisan storage:link
fi

# Explicit opt-in only. Never run migrations concurrently across replicas.
if [[ "${RUN_MIGRATIONS:-false}" == 'true' ]]; then
    artisan migrate --force
else
    # Apply required checkout, administration and catalog migrations before serving requests.
    artisan migrate --force --path=database/migrations/2026_11_04_000003_record_sale_entry_method.php
    artisan migrate --force --path=database/migrations/2026_11_04_000004_create_backup_settings.php
    artisan migrate --force --path=database/migrations/2026_11_07_000001_add_discount_breakdown_and_near_expiry_default.php
    artisan migrate --force --path=database/migrations/2026_11_10_000001_add_brand_categories.php
    artisan migrate --force --path=database/migrations/2026_11_10_000002_create_cashier_shifts.php
    artisan migrate --force --path=database/migrations/2026_11_10_000002_add_product_description.php
    artisan migrate --force --path=database/migrations/2026_11_23_000001_create_product_units.php
    artisan migrate --force --path=database/migrations/2026_12_04_000001_hash_plaintext_passwords.php
    artisan migrate --force --path=database/migrations/2026_12_05_000001_add_promotion_end_fields.php
    artisan migrate --force --path=database/migrations/2026_12_13_000001_create_role_permissions.php
    artisan migrate --force --path=database/migrations/2026_12_17_000001_create_supplier_categories.php
    artisan migrate --force --path=database/migrations/2026_12_18_000001_create_product_unit_barcodes.php
    artisan migrate --force --path=database/migrations/2026_12_19_000001_add_batch_selling_price.php
    artisan migrate --force --path=database/migrations/2026_12_21_000001_group_stock_into_three_batches.php
    artisan migrate --force --path=database/migrations/2026_12_22_000001_standard_numbers_for_grouped_batches.php
    artisan migrate --force --path=database/migrations/2026_12_23_000001_add_batch_barcode_pending.php
fi
if [[ "${SEED_DEMO_USERS:-false}" == 'true' ]]; then
    artisan accounts:seed-demo
fi
if [[ "${SEED_INITIAL_SUPERADMIN:-false}" == 'true' ]]; then
    artisan accounts:seed-initial-superadmin
fi
artisan config:cache
if ! artisan route:cache; then
    echo 'Route cache unavailable; continuing with uncached routes.' >&2
    artisan route:clear
fi
artisan view:cache

# Replace only PORT, preserving Nginx's own $uri/$query_string variables.
envsubst '${PORT}' < /etc/nginx/templates/kita.conf.template > /etc/nginx/conf.d/kita.conf
nginx -t
php-fpm -t

php_pid=''
nginx_pid=''
import_pid=''
scheduler_pid=''
stop_services() {
    trap - TERM INT
    [[ -z "$scheduler_pid" ]] || kill -TERM "$scheduler_pid" 2>/dev/null || true
    [[ -z "$import_pid" ]] || kill -TERM "$import_pid" 2>/dev/null || true
    [[ -z "$nginx_pid" ]] || kill -QUIT "$nginx_pid" 2>/dev/null || true
    [[ -z "$php_pid" ]] || kill -QUIT "$php_pid" 2>/dev/null || true
    wait || true
}
trap 'stop_services; exit 0' TERM INT
php-fpm -F &
php_pid=$!
# FPM starts asynchronously. Do not expose HTTP to Render's startup probes
# until the FastCGI listener exists; fail clearly if FPM exits or never binds.
fpm_ready=false
for ((attempt=1; attempt<=30; attempt++)); do
    if ! kill -0 "$php_pid" 2>/dev/null; then
        echo 'PHP-FPM exited before opening port 9000. Check the FPM errors above.' >&2
        stop_services
        exit 1
    fi
    if php -r '$socket = @fsockopen("127.0.0.1", 9000, $errno, $error, 0.5); if ($socket === false) { exit(1); } fclose($socket);'; then
        fpm_ready=true
        break
    fi
    sleep 1
done
if [[ "$fpm_ready" != true ]]; then
    echo 'PHP-FPM did not open port 9000 within the startup deadline.' >&2
    stop_services
    exit 1
fi
echo 'PHP-FPM listener ready; starting Nginx.'
nginx -g 'daemon off;' &
nginx_pid=$!
# Runs the daily backup at the saved time, only while this instance is awake.
gosu www-data php artisan schedule:work &
scheduler_pid=$!
# Imports can take several minutes over a remote database. Never delay the web
# listener for this optional job, and never let its exit stop the web servers.
if [[ "${LOAD_GROCERY_PRESENTATION:-false}" == 'true' ]]; then
    if [[ -z "${PRESENTATION_ADMIN_EMAIL:-}" || -z "${PRESENTATION_MANAGER_EMAIL:-}" ]]; then
        echo 'Presentation import skipped: set both presentation account emails.' >&2
    else
        echo 'Starting grocery import in background. Service readiness does not mean the import has completed.'
        gosu www-data php artisan presentation:load-grocery "$PRESENTATION_ADMIN_EMAIL" "$PRESENTATION_MANAGER_EMAIL" --apply --expand &
        import_pid=$!
    fi
fi
# Either server exiting ends the container, allowing Render to restart it.
set +e
wait -n "$php_pid" "$nginx_pid"
status=$?
set -e
stop_services
if [[ "$status" == 0 ]]; then status=1; fi
exit "$status"
