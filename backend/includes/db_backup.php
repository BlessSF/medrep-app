<?php
// ============================================================
//  db_backup.php — full database dump, streamed so big tables never
//  have to fit in memory.
//
//  Two output formats:
//    'mysql'    — MySQL / MariaDB .sql (phpMyAdmin, Hostinger, XAMPP, mysql CLI)
//    'postgres' — PostgreSQL .sql (Supabase SQL editor, psql). Column types,
//                 keys, indexes, auto-increment ids and foreign keys are
//                 translated; everything runs inside one BEGIN…COMMIT so a
//                 failed import changes nothing.
//
//  Everything is read from the live database (SHOW CREATE TABLE,
//  SHOW COLUMNS, SHOW INDEX …), so new tables and columns are picked up
//  automatically — nothing here lists table names by hand.
// ============================================================

function bk_my(string $s): string { return '`' . str_replace('`', '``', $s) . '`'; }
function bk_pg(string $s): string { return '"' . str_replace('"', '""', $s) . '"'; }

/** Base tables and views in the current database. */
function bk_objects(mysqli $conn): array {
    $tables = []; $views = [];
    $r = $conn->query('SHOW FULL TABLES');
    if (!$r) throw new RuntimeException('Could not list tables: ' . $conn->error);
    while ($row = $r->fetch_row()) {
        if (strtoupper((string)$row[1]) === 'VIEW') $views[] = $row[0];
        else $tables[] = $row[0];
    }
    $r->free();
    sort($tables, SORT_STRING);
    sort($views, SORT_STRING);
    return ['tables' => $tables, 'views' => $views];
}

/** Table name, exact row count and on-disk size, for the Settings page. */
function bk_overview(mysqli $conn): array {
    $sizes = [];
    $r = $conn->query('SELECT TABLE_NAME, COALESCE(DATA_LENGTH,0) + COALESCE(INDEX_LENGTH,0) AS bytes
                       FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()');
    if ($r) { while ($row = $r->fetch_assoc()) $sizes[$row['TABLE_NAME']] = (int)$row['bytes']; $r->free(); }
    $out = [];
    foreach (bk_objects($conn)['tables'] as $t) {
        $c = $conn->query('SELECT COUNT(*) FROM ' . bk_my($t));
        $n = $c ? (int)$c->fetch_row()[0] : 0;
        if ($c) $c->free();
        $out[] = ['name' => $t, 'rows' => $n, 'bytes' => $sizes[$t] ?? 0];
    }
    return $out;
}

/** The session's offset from UTC, e.g. "+08:00", so TIMESTAMP columns restore exactly. */
function bk_tz_offset(mysqli $conn): string {
    $r = $conn->query('SELECT TIMEDIFF(NOW(), UTC_TIMESTAMP())');
    $raw = $r ? (string)$r->fetch_row()[0] : '00:00:00';
    if ($r) $r->free();
    $sign = ($raw !== '' && $raw[0] === '-') ? '-' : '+';
    return $sign . substr(ltrim($raw, '-+'), 0, 5);
}

// ------------------------------------------------------------
//  Column / index / foreign-key introspection
// ------------------------------------------------------------

/** Columns of a table with the PostgreSQL type each one maps to. */
function bk_columns(mysqli $conn, string $table): array {
    $r = $conn->query('SHOW FULL COLUMNS FROM ' . bk_my($table));
    if (!$r) throw new RuntimeException("Could not read columns of $table: " . $conn->error);
    $cols = [];
    while ($c = $r->fetch_assoc()) {
        $type = strtolower(trim((string)$c['Type']));
        $info = bk_map_type($type, (string)($c['Extra'] ?? ''));
        $cols[] = [
            'name'     => $c['Field'],
            'type'     => $type,
            'nullable' => strtoupper((string)$c['Null']) === 'YES',
            'default'  => $c['Default'],
            'extra'    => strtolower((string)($c['Extra'] ?? '')),
            'kind'     => $info['kind'],
            'pg'       => $info['pg'],
            'bits'     => $info['bits'],
            'ai'       => strpos(strtolower((string)($c['Extra'] ?? '')), 'auto_increment') !== false,
        ];
    }
    $r->free();
    return $cols;
}

/** MySQL column type -> value kind (num|str|bin|bit|date|time) + PostgreSQL type. */
function bk_map_type(string $type, string $extra): array {
    $unsigned = strpos($type, 'unsigned') !== false;
    if (preg_match('/^(enum|set)\b/', $type)) return ['kind' => 'str', 'pg' => 'text', 'bits' => 0];
    if (!preg_match('/^([a-z]+)\s*(?:\(([^)]*)\))?/', $type, $m)) return ['kind' => 'str', 'pg' => 'text', 'bits' => 0];
    $base = $m[1]; $arg = $m[2] ?? '';
    $num = function ($pg) { return ['kind' => 'num', 'pg' => $pg, 'bits' => 0]; };
    switch ($base) {
        case 'tinyint':   return $num('smallint');
        case 'smallint':  return $num($unsigned ? 'integer' : 'smallint');
        case 'mediumint': return $num('integer');
        case 'int': case 'integer': return $num($unsigned ? 'bigint' : 'integer');
        case 'bigint':    return $num($unsigned ? 'numeric(20,0)' : 'bigint');
        case 'decimal': case 'numeric': case 'dec': case 'fixed':
            $pa = array_map('trim', explode(',', $arg !== '' ? $arg : '10,0'));
            return $num('numeric(' . (int)$pa[0] . ',' . (int)($pa[1] ?? 0) . ')');
        case 'float':     return $num('real');
        case 'double': case 'real': return $num('double precision');
        case 'year':      return $num('smallint');
        case 'char':      return ['kind' => 'str', 'pg' => 'char(' . max(1, (int)$arg) . ')', 'bits' => 0];
        case 'varchar':   return ['kind' => 'str', 'pg' => 'varchar(' . max(1, (int)$arg) . ')', 'bits' => 0];
        case 'tinytext': case 'text': case 'mediumtext': case 'longtext':
            return ['kind' => 'str', 'pg' => 'text', 'bits' => 0];
        case 'json':      return ['kind' => 'str', 'pg' => 'json', 'bits' => 0];
        case 'date':      return ['kind' => 'date', 'pg' => 'date', 'bits' => 0];
        case 'datetime': case 'timestamp':
            return ['kind' => 'date', 'pg' => 'timestamp' . ($arg !== '' ? '(' . (int)$arg . ')' : ''), 'bits' => 0];
        case 'time':      return ['kind' => 'time', 'pg' => 'time' . ($arg !== '' ? '(' . (int)$arg . ')' : ''), 'bits' => 0];
        case 'bit':       return ['kind' => 'bit', 'pg' => 'bit(' . max(1, (int)$arg) . ')', 'bits' => max(1, (int)$arg)];
        case 'tinyblob': case 'blob': case 'mediumblob': case 'longblob':
        case 'binary': case 'varbinary':
        case 'geometry': case 'point': case 'linestring': case 'polygon':
        case 'multipoint': case 'multilinestring': case 'multipolygon': case 'geometrycollection':
            return ['kind' => 'bin', 'pg' => 'bytea', 'bits' => 0];
    }
    return ['kind' => 'str', 'pg' => 'text', 'bits' => 0];
}

/** Indexes grouped by name: ['name'=>, 'unique'=>bool, 'primary'=>bool, 'cols'=>[...], 'skip'=>bool]. */
function bk_indexes(mysqli $conn, string $table): array {
    $r = $conn->query('SHOW INDEX FROM ' . bk_my($table));
    $by = [];
    if ($r) {
        while ($i = $r->fetch_assoc()) {
            $n = $i['Key_name'];
            if (!isset($by[$n])) {
                $type = strtoupper((string)($i['Index_type'] ?? 'BTREE'));
                $by[$n] = [
                    'name' => $n, 'primary' => $n === 'PRIMARY',
                    'unique' => (int)$i['Non_unique'] === 0, 'cols' => [],
                    'skip' => in_array($type, ['FULLTEXT', 'SPATIAL'], true),
                ];
            }
            if ($i['Column_name'] === null) $by[$n]['skip'] = true; // functional index
            else $by[$n]['cols'][(int)$i['Seq_in_index']] = $i['Column_name'];
        }
        $r->free();
    }
    foreach ($by as &$ix) { ksort($ix['cols']); $ix['cols'] = array_values($ix['cols']); }
    return array_values($by);
}

function bk_foreign_keys(mysqli $conn, string $table): array {
    $sql = 'SELECT k.CONSTRAINT_NAME AS cname, k.COLUMN_NAME AS col, k.REFERENCED_TABLE_NAME AS rtable,
                   k.REFERENCED_COLUMN_NAME AS rcol, rc.UPDATE_RULE AS urule, rc.DELETE_RULE AS drule
            FROM information_schema.KEY_COLUMN_USAGE k
            JOIN information_schema.REFERENTIAL_CONSTRAINTS rc
              ON rc.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND rc.CONSTRAINT_NAME = k.CONSTRAINT_NAME
                 AND rc.TABLE_NAME = k.TABLE_NAME
            WHERE k.TABLE_SCHEMA = DATABASE() AND k.TABLE_NAME = ? AND k.REFERENCED_TABLE_NAME IS NOT NULL
            ORDER BY k.CONSTRAINT_NAME, k.ORDINAL_POSITION';
    $st = $conn->prepare($sql);
    if (!$st) return [];
    $st->bind_param('s', $table);
    $st->execute();
    $res = $st->get_result();
    $by = [];
    while ($x = $res->fetch_assoc()) {
        $n = $x['cname'];
        if (!isset($by[$n])) $by[$n] = ['name' => $n, 'cols' => [], 'rtable' => $x['rtable'], 'rcols' => [], 'u' => $x['urule'], 'd' => $x['drule']];
        $by[$n]['cols'][] = $x['col'];
        $by[$n]['rcols'][] = $x['rcol'];
    }
    $st->close();
    return array_values($by);
}

// ------------------------------------------------------------
//  Value formatting
// ------------------------------------------------------------

function bk_is_num(string $v): bool {
    return (bool)preg_match('/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/', $v);
}

function bk_my_value(mysqli $conn, ?string $v, array $col): string {
    if ($v === null) return 'NULL';
    switch ($col['kind']) {
        case 'num': return bk_is_num($v) ? $v : "'" . $conn->real_escape_string($v) . "'";
        case 'bin': return $v === '' ? "''" : '0x' . $v;          // selected as HEX()
        case 'bit': return "b'" . $v . "'";                        // selected as BIN()
        default:    return "'" . $conn->real_escape_string($v) . "'";
    }
}

function bk_pg_value(?string $v, array $col): string {
    if ($v === null) return 'NULL';
    switch ($col['kind']) {
        case 'num':
            return bk_is_num($v) ? $v : "'" . str_replace("'", "''", $v) . "'";
        case 'bin':
            return "'\\x" . $v . "'";
        case 'bit':
            return "B'" . str_pad($v, $col['bits'], '0', STR_PAD_LEFT) . "'";
        case 'date':
            // MySQL allows 0000-00-00; PostgreSQL does not.
            if (preg_match('/^0000-|^\d{4}-00-|^\d{4}-\d\d-00/', $v)) {
                if ($col['nullable']) return 'NULL';
                return $col['pg'] === 'date' ? "'0001-01-01'" : "'0001-01-01 00:00:00'";
            }
            return "'" . $v . "'";
        default:
            return "'" . str_replace(["\0", "'"], ['', "''"], $v) . "'";
    }
}

/** SELECT list: binary and bit columns are fetched as hex / binary text so nothing is mangled. */
function bk_select_list(array $cols): string {
    $parts = [];
    foreach ($cols as $c) {
        $q = bk_my($c['name']);
        if ($c['kind'] === 'bin')      $parts[] = "HEX($q) AS $q";
        elseif ($c['kind'] === 'bit')  $parts[] = "BIN($q) AS $q";
        else                           $parts[] = $q;
    }
    return implode(', ', $parts);
}

// ------------------------------------------------------------
//  PostgreSQL DDL
// ------------------------------------------------------------

function bk_pg_name(string $base, array &$used): string {
    $n = $base;
    if (strlen($n) > 63) $n = substr($n, 0, 54) . '_' . substr(md5($base), 0, 8);
    $i = 2;
    while (isset($used[strtolower($n)])) { $n = substr($base, 0, 58) . '_' . $i++; }
    $used[strtolower($n)] = true;
    return $n;
}

function bk_pg_default(array $c): string {
    $d = $c['default'];
    if ($d === null || $c['ai']) return '';
    $d = (string)$d;
    if (strpos($c['extra'], 'generated') !== false && strpos($c['extra'], 'default_generated') === false) return '';
    switch ($c['kind']) {
        case 'num':  return bk_is_num($d) ? ' DEFAULT ' . $d : '';
        case 'str':
            if ($c['pg'] === 'json') return '';
            return " DEFAULT '" . str_replace("'", "''", $d) . "'";
        case 'date':
            if (preg_match('/^(current_timestamp|now|localtimestamp|localtime)(\(\d*\))?$/i', $d)) return ' DEFAULT CURRENT_TIMESTAMP';
            if ($c['pg'] === 'date' && preg_match('/^\d{4}-\d\d-\d\d$/', $d) && substr($d, 0, 4) !== '0000') return " DEFAULT '$d'";
            if (preg_match('/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?$/', $d) && substr($d, 0, 4) !== '0000') return " DEFAULT '$d'";
            return '';
        case 'time': return preg_match('/^\d\d:\d\d:\d\d(\.\d+)?$/', $d) ? " DEFAULT '$d'" : '';
    }
    return '';
}

function bk_pg_create_table(string $table, array $cols, array $indexes, array &$used): string {
    $lines = [];
    foreach ($cols as $c) {
        $type = $c['pg'];
        $ident = '';
        if ($c['ai']) {
            if ($type === 'numeric(20,0)') $type = 'bigint';
            if (in_array($type, ['smallint', 'integer', 'bigint'], true)) $ident = ' GENERATED BY DEFAULT AS IDENTITY';
        }
        $lines[] = '  ' . bk_pg($c['name']) . ' ' . $type . $ident
                 . ($c['nullable'] && !$c['ai'] ? '' : ' NOT NULL') . bk_pg_default($c);
    }
    foreach ($indexes as $ix) {
        if ($ix['skip'] || !$ix['cols']) continue;
        $cols = implode(', ', array_map('bk_pg', $ix['cols']));
        if ($ix['primary']) {
            $lines[] = '  PRIMARY KEY (' . $cols . ')';
        } elseif ($ix['unique']) {
            $lines[] = '  CONSTRAINT ' . bk_pg(bk_pg_name($table . '_' . $ix['name'] . '_key', $used)) . ' UNIQUE (' . $cols . ')';
        }
    }
    return 'CREATE TABLE ' . bk_pg($table) . " (\n" . implode(",\n", $lines) . "\n);\n";
}

// ------------------------------------------------------------
//  Streaming helpers
// ------------------------------------------------------------

/**
 * Stream every row of $table as batched INSERT statements.
 * Returns ['rows' => int, 'max' => max value of the auto-increment column or null].
 */
function bk_stream_rows(mysqli $conn, string $table, array $cols, string $format, callable $emit): array {
    $names = array_map(function ($c) use ($format) { return $format === 'postgres' ? bk_pg($c['name']) : bk_my($c['name']); }, $cols);
    $head = 'INSERT INTO ' . ($format === 'postgres' ? bk_pg($table) : bk_my($table)) . ' (' . implode(', ', $names) . ") VALUES\n";
    $aiCol = null;
    foreach ($cols as $c) if ($c['ai']) { $aiCol = $c['name']; break; }

    $res = $conn->query('SELECT ' . bk_select_list($cols) . ' FROM ' . bk_my($table), MYSQLI_USE_RESULT);
    if (!$res) throw new RuntimeException("Could not read table $table: " . $conn->error);

    $rows = 0; $max = null; $batch = []; $size = 0;
    $flush = function () use (&$batch, &$size, $head, $emit) {
        if (!$batch) return;
        $emit($head . implode(",\n", $batch) . ";\n");
        $batch = []; $size = 0;
    };
    while ($row = $res->fetch_assoc()) {
        $vals = [];
        foreach ($cols as $c) {
            $v = $row[$c['name']];
            $vals[] = $format === 'postgres' ? bk_pg_value($v, $c) : bk_my_value($conn, $v, $c);
        }
        if ($aiCol !== null && $row[$aiCol] !== null && is_numeric($row[$aiCol])) {
            $n = (float)$row[$aiCol];
            if ($max === null || $n > $max) $max = $n;
        }
        $line = '(' . implode(', ', $vals) . ')';
        $batch[] = $line; $size += strlen($line); $rows++;
        if ($size >= 400000 || count($batch) >= 500) $flush();
    }
    $res->free();
    $flush();
    return ['rows' => $rows, 'max' => $max];
}

/**
 * Write a full backup to $write(string $chunk).
 * Returns ['tables' => n, 'rows' => n, 'bytes' => n].
 * Throws on any error, after writing a FAILED marker (and, for PostgreSQL, WITHOUT the final
 * COMMIT, so a half-written file can never half-import).
 */
function bk_dump(mysqli $conn, string $format, callable $write, string $generated = ''): array {
    if (!in_array($format, ['mysql', 'postgres'], true)) throw new InvalidArgumentException('Unknown backup format.');
    $pg = $format === 'postgres';

    $bytes = 0; $buf = '';
    $emit = function (string $s) use (&$bytes, &$buf, $write) {
        $buf .= $s;
        if (strlen($buf) >= 65536) { $bytes += strlen($buf); $write($buf); $buf = ''; }
    };
    $finish = function () use (&$bytes, &$buf, $write) {
        if ($buf !== '') { $bytes += strlen($buf); $write($buf); $buf = ''; }
    };

    $dbname = '';
    $r = $conn->query('SELECT DATABASE()');
    if ($r) { $dbname = (string)$r->fetch_row()[0]; $r->free(); }
    $version = $conn->server_info;
    $obj = bk_objects($conn);
    $tables = $obj['tables'];

    try {
        $emit("-- ============================================================\n");
        $emit('-- MEDREP database backup — ' . ($pg ? 'PostgreSQL / Supabase' : 'MySQL / MariaDB') . "\n");
        if ($generated !== '') $emit("-- Generated: $generated\n");
        $emit("-- Source database: $dbname (MySQL server $version)\n");
        $emit('-- Tables: ' . count($tables) . "\n");
        $emit("-- ============================================================\n\n");

        $meta = []; $totalRows = 0; $counts = [];

        if ($pg) {
            $emit("-- Run this on an EMPTY database (a new Supabase project is ideal).\n");
            $emit("-- If a table with the same name already exists the import stops with an error and\n");
            $emit("-- changes nothing, because the whole file is one transaction.\n");
            $emit("-- Every table has Row Level Security switched on with no policies, so nothing is\n");
            $emit("-- readable through Supabase's public API until you add policies on purpose.\n\n");
            $emit("BEGIN;\nSET client_encoding = 'UTF8';\nSET standard_conforming_strings = on;\n\n");

            $used = [];
            foreach ($tables as $t) {
                $cols = bk_columns($conn, $t);
                $idx = bk_indexes($conn, $t);
                $meta[$t] = ['cols' => $cols, 'idx' => $idx];
                $emit('-- Table ' . $t . "\n");
                $emit(bk_pg_create_table($t, $cols, $idx, $used) . "\n");
            }
            $emit("-- ---- data ----\n\n");
            $identityFix = [];
            foreach ($tables as $t) {
                $emit('-- Data for ' . $t . "\n");
                $res = bk_stream_rows($conn, $t, $meta[$t]['cols'], 'postgres', $emit);
                $counts[$t] = $res['rows']; $totalRows += $res['rows'];
                foreach ($meta[$t]['cols'] as $c) {
                    if ($c['ai']) { $identityFix[] = [$t, $c['name'], $res['max']]; break; }
                }
                $emit("\n");
            }
            // Next generated id continues after the highest imported one.
            foreach ($identityFix as [$t, $col, $max]) {
                $next = $max === null ? 1 : (int)floor($max) + 1;
                $emit('ALTER TABLE ' . bk_pg($t) . ' ALTER COLUMN ' . bk_pg($col) . " RESTART WITH $next;\n");
            }
            $emit("\n-- ---- indexes ----\n");
            foreach ($tables as $t) {
                foreach ($meta[$t]['idx'] as $ix) {
                    if ($ix['primary'] || $ix['unique'] || $ix['skip'] || !$ix['cols']) continue;
                    $emit('CREATE INDEX ' . bk_pg(bk_pg_name($t . '_' . $ix['name'] . '_idx', $used)) . ' ON ' . bk_pg($t)
                        . ' (' . implode(', ', array_map('bk_pg', $ix['cols'])) . ");\n");
                }
            }
            // Foreign keys only where the referenced columns are unique in PostgreSQL too.
            $uniq = [];
            foreach ($tables as $t) {
                foreach ($meta[$t]['idx'] as $ix) {
                    if (($ix['primary'] || $ix['unique']) && !$ix['skip'] && $ix['cols']) {
                        $k = $ix['cols']; sort($k); $uniq[$t][] = implode("\0", $k);
                    }
                }
            }
            $emit("\n-- ---- foreign keys ----\n");
            foreach ($tables as $t) {
                foreach (bk_foreign_keys($conn, $t) as $fk) {
                    $k = $fk['rcols']; sort($k);
                    if (!in_array($fk['rtable'], $tables, true) || !in_array(implode("\0", $k), $uniq[$fk['rtable']] ?? [], true)) {
                        $emit('-- skipped foreign key ' . $fk['name'] . " (referenced columns are not unique)\n");
                        continue;
                    }
                    $rule = function ($x) { return in_array($x, ['CASCADE', 'SET NULL', 'SET DEFAULT', 'RESTRICT', 'NO ACTION'], true) ? $x : 'NO ACTION'; };
                    $emit('ALTER TABLE ' . bk_pg($t) . ' ADD CONSTRAINT ' . bk_pg(bk_pg_name($t . '_' . $fk['name'], $used))
                        . ' FOREIGN KEY (' . implode(', ', array_map('bk_pg', $fk['cols'])) . ') REFERENCES '
                        . bk_pg($fk['rtable']) . ' (' . implode(', ', array_map('bk_pg', $fk['rcols'])) . ')'
                        . ' ON UPDATE ' . $rule($fk['u']) . ' ON DELETE ' . $rule($fk['d']) . ";\n");
                }
            }
            $emit("\n-- ---- security ----\n");
            foreach ($tables as $t) $emit('ALTER TABLE ' . bk_pg($t) . " ENABLE ROW LEVEL SECURITY;\n");
            if ($obj['views']) {
                $emit("\n-- Views are written in MySQL syntax, so they are not copied here: " . implode(', ', $obj['views']) . "\n");
            }
            $emit("\n-- Row counts written: ");
            $emit(implode(', ', array_map(function ($t) use ($counts) { return $t . '=' . $counts[$t]; }, $tables)) . "\n");
            $emit("COMMIT;\n-- End of backup\n");
        } else {
            $emit("SET NAMES utf8mb4;\n");
            $emit("SET time_zone = '" . bk_tz_offset($conn) . "';\n");
            $emit("SET FOREIGN_KEY_CHECKS = 0;\nSET UNIQUE_CHECKS = 0;\nSET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO';\n\n");

            foreach ($tables as $t) {
                $cr = $conn->query('SHOW CREATE TABLE ' . bk_my($t));
                if (!$cr) throw new RuntimeException("Could not read the structure of $t: " . $conn->error);
                $ddl = $cr->fetch_row()[1]; $cr->free();
                $cols = bk_columns($conn, $t);
                $emit('-- Table ' . $t . "\n");
                $emit('DROP TABLE IF EXISTS ' . bk_my($t) . ";\n" . $ddl . ";\n\n");
                $res = bk_stream_rows($conn, $t, $cols, 'mysql', $emit);
                $counts[$t] = $res['rows']; $totalRows += $res['rows'];
                $emit("\n");
            }
            foreach ($obj['views'] as $v) {
                $vr = $conn->query('SHOW CREATE VIEW ' . bk_my($v));
                if (!$vr) { $emit('-- could not read view ' . $v . "\n"); continue; }
                $ddl = $vr->fetch_row()[1]; $vr->free();
                $ddl = preg_replace('/DEFINER\s*=\s*`[^`]*`@`[^`]*`\s*/i', '', $ddl);
                $emit('-- View ' . $v . "\nDROP VIEW IF EXISTS " . bk_my($v) . ";\n" . $ddl . ";\n\n");
            }
            $tr = $conn->query('SHOW TRIGGERS');
            if ($tr) {
                $trigs = [];
                while ($x = $tr->fetch_assoc()) $trigs[] = $x['Trigger'];
                $tr->free();
                foreach ($trigs as $name) {
                    $cr = $conn->query('SHOW CREATE TRIGGER ' . bk_my($name));
                    if (!$cr) continue;
                    $row = $cr->fetch_assoc(); $cr->free();
                    $sql = $row['SQL Original Statement'] ?? '';
                    if ($sql === '') continue;
                    $sql = preg_replace('/DEFINER\s*=\s*`[^`]*`@`[^`]*`\s*/i', '', $sql);
                    $emit("-- Trigger $name\nDROP TRIGGER IF EXISTS " . bk_my($name) . ";\nDELIMITER ;;\n$sql;;\nDELIMITER ;\n\n");
                }
            }
            $emit("SET FOREIGN_KEY_CHECKS = 1;\nSET UNIQUE_CHECKS = 1;\n\n");
            $emit('-- Row counts written: ' . implode(', ', array_map(function ($t) use ($counts) { return $t . '=' . $counts[$t]; }, $tables)) . "\n");
            $emit("-- End of backup\n");
        }
        $finish();
        return ['tables' => count($tables), 'rows' => $totalRows, 'bytes' => $bytes];
    } catch (Throwable $e) {
        $emit("\n-- !!! BACKUP FAILED: " . str_replace(["\r", "\n"], ' ', $e->getMessage()) . "\n");
        $emit($pg ? "-- (no COMMIT written, so importing this file changes nothing)\n" : "-- Do not use this file: it is incomplete.\n");
        $finish();
        throw $e;
    }
}