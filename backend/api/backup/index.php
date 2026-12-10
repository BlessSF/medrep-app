<?php
// ============================================================
//  /api/backup/index.php   (admin only)
//
//  GET                          -> backup status for the Settings page
//  GET  ?download=1&format=mysql|postgres  -> the .sql file
//  POST {interval_days: 0|7|14|30}         -> change the reminder interval
//
//  "Last backup" is only recorded after a download has been written out
//  completely, so a cancelled or failed download never silences the reminder.
// ============================================================
require_once __DIR__ . '/../../includes/api_helpers.php';
require_once __DIR__ . '/../../includes/db_backup.php';

$username = require_login();
require_role($conn, $username, ['admin']);
$branch = current_branch();

$conn->query("CREATE TABLE IF NOT EXISTS app_settings (
    k VARCHAR(100) NOT NULL PRIMARY KEY,
    v TEXT
)");
$conn->query("CREATE TABLE IF NOT EXISTS backup_history (
    id INT AUTO_INCREMENT PRIMARY KEY,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    username VARCHAR(100) NOT NULL DEFAULT '',
    branch VARCHAR(100) NOT NULL DEFAULT '',
    format VARCHAR(20) NOT NULL DEFAULT '',
    bytes BIGINT NOT NULL DEFAULT 0,
    tables_count INT NOT NULL DEFAULT 0,
    rows_count BIGINT NOT NULL DEFAULT 0
)");

const BACKUP_INTERVALS = [0, 7, 14, 30];

function backup_interval(mysqli $conn): int {
    $r = $conn->query("SELECT v FROM app_settings WHERE k = 'backup_interval_days'");
    $row = $r ? $r->fetch_assoc() : null;
    if ($r) $r->free();
    if (!$row) return 7;
    $n = (int)$row['v'];
    return in_array($n, BACKUP_INTERVALS, true) ? $n : 7;
}

function backup_status(mysqli $conn): array {
    $interval = backup_interval($conn);

    $last = null; $since = null;
    $r = $conn->query('SELECT id, created_at, username, branch, format, bytes, tables_count, rows_count,
                              TIMESTAMPDIFF(SECOND, created_at, NOW()) AS seconds_since
                       FROM backup_history ORDER BY id DESC LIMIT 1');
    if ($r) {
        $last = $r->fetch_assoc() ?: null;
        $r->free();
    }
    if ($last) { $since = max(0, (int)$last['seconds_since']); unset($last['seconds_since']); }

    $history = [];
    $r = $conn->query('SELECT id, created_at, username, branch, format, bytes, tables_count, rows_count
                       FROM backup_history ORDER BY id DESC LIMIT 8');
    if ($r) { while ($x = $r->fetch_assoc()) $history[] = $x; $r->free(); }

    $tables = bk_overview($conn);
    $totalRows = 0; $totalBytes = 0;
    foreach ($tables as $t) { $totalRows += $t['rows']; $totalBytes += $t['bytes']; }

    $db = ''; $now = '';
    $r = $conn->query('SELECT DATABASE() AS d, NOW() AS n');
    if ($r) { $x = $r->fetch_assoc(); $db = $x['d']; $now = $x['n']; $r->free(); }

    return [
        'db_name'       => $db,
        'server_now'    => $now,
        'interval_days' => $interval,
        'last'          => $last,
        'seconds_since' => $since,
        // Reminder is due when reminders are on and there is no backup yet, or it is older than the interval.
        'due'           => $interval > 0 && ($last === null || $since >= $interval * 86400),
        'tables'        => $tables,
        'total_rows'    => $totalRows,
        'total_bytes'   => $totalBytes,
        'history'       => $history,
    ];
}

// ---------------- POST: reminder interval ----------------
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $data = json_input();
    $days = (int)($data['interval_days'] ?? -1);
    if (!in_array($days, BACKUP_INTERVALS, true)) json_error('Choose 7, 14 or 30 days, or turn reminders off.');
    $v = (string)$days;
    $st = $conn->prepare("INSERT INTO app_settings (k, v) VALUES ('backup_interval_days', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)");
    $st->bind_param('s', $v);
    $st->execute();
    $st->close();
    log_action($conn, $username, 'Backup reminder changed', $days === 0 ? 'Backup reminders turned off' : "Remind every $days days", $branch);
    json_success(backup_status($conn));
}

// ---------------- GET: download ----------------
if (isset($_GET['download'])) {
    $format = $_GET['format'] ?? '';
    if (!in_array($format, ['mysql', 'postgres'], true)) json_error('Unknown backup format.');

    // Free the session lock so the rest of the app keeps working during a long download.
    session_write_close();
    @set_time_limit(0);
    ignore_user_abort(true);
    @ini_set('zlib.output_compression', '0');
    while (ob_get_level() > 0) @ob_end_clean();

    $tz = new DateTimeZone('Asia/Manila');
    $nowPh = new DateTime('now', $tz);
    $dbr = $conn->query('SELECT DATABASE()');
    $db = $dbr ? (string)$dbr->fetch_row()[0] : 'database';
    $safeDb = preg_replace('/[^A-Za-z0-9_-]+/', '_', $db) ?: 'database';
    $file = 'medrep-' . $safeDb . '-' . $nowPh->format('Ymd-Hi') . '-' . ($format === 'postgres' ? 'supabase' : 'mysql') . '.sql';

    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="' . $file . '"');
    header('X-Accel-Buffering: no');
    header('X-Content-Type-Options: nosniff');

    try {
        $result = bk_dump($conn, $format, function ($chunk) { echo $chunk; flush(); }, $nowPh->format('Y-m-d H:i:s') . ' (Asia/Manila)');
    } catch (Throwable $e) {
        error_log('MEDREP backup failed: ' . $e->getMessage());
        exit;
    }

    $st = $conn->prepare('INSERT INTO backup_history (username, branch, format, bytes, tables_count, rows_count) VALUES (?, ?, ?, ?, ?, ?)');
    if ($st) {
        $st->bind_param('sssiii', $username, $branch, $format, $result['bytes'], $result['tables'], $result['rows']);
        $st->execute();
        $st->close();
    }
    log_action($conn, $username, 'Database backup',
        'Downloaded full backup (' . ($format === 'postgres' ? 'Supabase / PostgreSQL' : 'MySQL') . ', ' . $result['tables'] . ' tables, ' . $result['rows'] . ' rows)', $branch);
    exit;
}

// ---------------- GET: status ----------------
json_success(backup_status($conn));