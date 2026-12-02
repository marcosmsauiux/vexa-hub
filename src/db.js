import fs from 'node:fs';
import path from 'node:path';
import initSqlJs from 'sql.js';

const dbFile = path.resolve(process.env.DB_FILE || './data/vexa.db');
let db;

function rowsFrom(stmt) {
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function persist() {
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const bytes=Buffer.from(db.export());
  const tmp=`${dbFile}.tmp-${process.pid}`;
  fs.writeFileSync(tmp,bytes);
  try{
    const fd=fs.openSync(tmp,'r+');
    try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
    fs.renameSync(tmp,dbFile);
  }catch(error){
    try{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}catch{}
    throw error;
  }
}

export async function initDb() {
  const SQL = await initSqlJs({ locateFile: file => path.resolve('node_modules/sql.js/dist', file) });
  if(fs.existsSync(dbFile)){
    const backup=`${dbFile}.startup.bak`;
    try{fs.copyFileSync(dbFile,backup);}catch{}
  }
  db = fs.existsSync(dbFile) ? new SQL.Database(fs.readFileSync(dbFile)) : new SQL.Database();
  db.run(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS app_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS admin_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      csrf_token TEXT NOT NULL,
      user_id TEXT NOT NULL DEFAULT 'admin',
      ip_hash TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS security_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      user_id TEXT,
      ip_hash TEXT,
      details_json TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS wordpress_connections (
      company_code TEXT PRIMARY KEY,
      base_url TEXT NOT NULL DEFAULT '',
      post_type TEXT NOT NULL DEFAULT 'tours',
      gateway_key_enc TEXT,
      safety_mode TEXT NOT NULL DEFAULT 'lab',
      expected_host TEXT NOT NULL DEFAULT '',
      allowed_post_ids TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL DEFAULT 'admin',
      endpoint_hash TEXT NOT NULL UNIQUE,
      subscription_enc TEXT NOT NULL,
      device_label TEXT,
      last_success_at TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS companies (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      -- Termos que identificam esta operadora no texto da demanda.
      match_terms TEXT,
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS destinations (
      code TEXT PRIMARY KEY,
      company_code TEXT NOT NULL,
      name TEXT NOT NULL,
      -- Termos que identificam este destino sem ambiguidade.
      match_terms TEXT,
      -- Termos que tambem aparecem quando a demanda fala da operadora, e por
      -- isso pontuam menos no ranqueamento.
      weak_match_terms TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY(company_code) REFERENCES companies(code)
    );
    CREATE TABLE IF NOT EXISTS seasons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      destination_code TEXT NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      UNIQUE(destination_code, code),
      FOREIGN KEY(destination_code) REFERENCES destinations(code)
    );
    CREATE TABLE IF NOT EXISTS demands (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_code TEXT,
      destination_code TEXT,
      season_code TEXT,
      source TEXT NOT NULL DEFAULT 'manual',
      requester TEXT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'portfolio_update',
      status TEXT NOT NULL DEFAULT 'new',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS slack_sync_state (
      channel_id TEXT PRIMARY KEY,
      last_ts TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS slack_user_cache (
      user_id TEXT PRIMARY KEY,
      display_name TEXT,
      real_name TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS slack_demand_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      demand_id INTEGER NOT NULL,
      channel_id TEXT NOT NULL,
      root_ts TEXT NOT NULL,
      message_ts TEXT NOT NULL,
      user_id TEXT,
      requester TEXT,
      text TEXT NOT NULL,
      is_root INTEGER NOT NULL DEFAULT 0,
      mentioned_target INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(channel_id,message_ts),
      FOREIGN KEY(demand_id) REFERENCES demands(id)
    );
    CREATE TABLE IF NOT EXISTS slack_demand_message_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      demand_id INTEGER NOT NULL,
      channel_id TEXT NOT NULL,
      root_ts TEXT NOT NULL,
      message_ts TEXT NOT NULL,
      user_id TEXT,
      requester TEXT,
      text TEXT NOT NULL,
      is_root INTEGER NOT NULL DEFAULT 0,
      mentioned_target INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(demand_id,channel_id,message_ts),
      FOREIGN KEY(demand_id) REFERENCES demands(id)
    );
    CREATE TABLE IF NOT EXISTS scope_match_memory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      destination_code TEXT NOT NULL,
      company_code TEXT NOT NULL,
      alias_text TEXT,
      normalized_text TEXT NOT NULL,
      confirmations INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_confirmed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(destination_code,normalized_text)
    );
    CREATE TABLE IF NOT EXISTS tour_match_memory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_code TEXT,
      destination_code TEXT,
      post_id INTEGER NOT NULL,
      post_title TEXT NOT NULL,
      alias_text TEXT,
      normalized_text TEXT NOT NULL,
      confirmations INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_confirmed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(company_code,destination_code,post_id,normalized_text)
    );
    CREATE TABLE IF NOT EXISTS format_memory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_code TEXT NOT NULL DEFAULT '',
      destination_code TEXT NOT NULL DEFAULT '',
      field_key TEXT NOT NULL,
      input_text TEXT NOT NULL,
      input_normalized TEXT NOT NULL,
      confirmed_value TEXT NOT NULL,
      confirmations INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_confirmed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(company_code,destination_code,field_key,input_normalized)
    );
    CREATE TABLE IF NOT EXISTS demand_targets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      demand_id INTEGER NOT NULL,
      post_id INTEGER NOT NULL,
      post_title TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'confirmed',
      last_changeset_id INTEGER,
      confirmed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at TEXT,
      UNIQUE(demand_id,post_id),
      FOREIGN KEY(demand_id) REFERENCES demands(id)
    );
    CREATE TABLE IF NOT EXISTS audit_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_code TEXT,
      destination_code TEXT,
      season_code TEXT,
      portfolio_url TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'registered',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS change_sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL,
      post_type TEXT NOT NULL,
      post_title TEXT,
      status TEXT NOT NULL DEFAULT 'preview',
      changes_json TEXT NOT NULL,
      before_json TEXT NOT NULL,
      after_json TEXT,
      verify_json TEXT,
      error_text TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      applied_at TEXT,
      rolled_back_at TEXT
    );
    CREATE TABLE IF NOT EXISTS tour_creations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_type TEXT NOT NULL,
      title TEXT NOT NULL,
      slug TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'preview',
      creation_token TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_post_id INTEGER,
      verify_json TEXT,
      error_text TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      applied_at TEXT,
      rolled_back_at TEXT
    );
  `);

  // Bancos criados por versoes anteriores nao tem as colunas de termos.
  ensureColumn('companies','match_terms','TEXT');
  ensureColumn('destinations','match_terms','TEXT');
  ensureColumn('destinations','weak_match_terms','TEXT');

  // Operadoras, destinos e temporadas de exemplo.
  //
  // Os termos de reconhecimento ficam no banco, nao no codigo: adicionar uma
  // operadora e configuracao, nao alteracao de codigo. match_terms sao termos
  // que identificam o destino sem ambiguidade; weak_match_terms sao termos que
  // tambem aparecem quando a demanda fala da operadora e nao do destino, e por
  // isso pontuam menos.
  //
  // Um deployment real cadastra os seus pela interface administrativa. Estes
  // existem para a aplicacao subir utilizavel numa maquina limpa.
  const companies = [
    ['norte','Operadora Norte','norte'],
    ['sul','Operadora Sul','sul'],
    ['leste','Operadora Leste','leste']
  ];
  const cStmt = db.prepare('INSERT OR IGNORE INTO companies(code,name,match_terms) VALUES (?,?,?)');
  companies.forEach(v => cStmt.run(v)); cStmt.free();

  const destinations = [
    ['serra','norte','Serra','serra',''],
    ['deserto','leste','Deserto','deserto',''],
    ['lagos','sul','Lagos','lagos',''],
    ['capital','sul','Capital','capital,centro','sul']
  ];
  const dStmt = db.prepare('INSERT OR IGNORE INTO destinations(code,company_code,name,match_terms,weak_match_terms) VALUES (?,?,?,?,?)');
  destinations.forEach(v => dStmt.run(v)); dStmt.free();

  const seasons = [
    ['serra','verao','Verão',1], ['serra','inverno','Inverno',1],
    ['lagos','verao','Verão',1], ['lagos','inverno','Inverno',1],
    ['capital','verao','Verão',1], ['capital','inverno','Inverno',1],
    // Um destino pode operar o ano inteiro, sem divisao de temporada.
    ['deserto','geral','Geral',1]
  ];
  const sStmt = db.prepare('INSERT OR IGNORE INTO seasons(destination_code,code,name,enabled) VALUES (?,?,?,?)');
  seasons.forEach(v => sStmt.run(v)); sStmt.free();

  ensureColumn('demands','target_post_id','INTEGER');
  ensureColumn('demands','target_post_title','TEXT');
  ensureColumn('demands','analysis_json','TEXT');
  ensureColumn('demands','proposal_json','TEXT');
  ensureColumn('demands','analyzed_at','TEXT');
  ensureColumn('demands','resolved_at','TEXT');
  ensureColumn('demands','source_ref','TEXT');
  ensureColumn('demands','source_channel_id','TEXT');
  ensureColumn('demands','source_channel_name','TEXT');
  ensureColumn('demands','source_user_id','TEXT');
  ensureColumn('demands','source_ts','TEXT');
  ensureColumn('demands','source_root_ts','TEXT');
  ensureColumn('demands','source_last_message_ts','TEXT');
  ensureColumn('demands','source_channel_scope','TEXT');
  ensureColumn('demands','target_confirmed_at','TEXT');
  ensureColumn('demands','source_group_ref','TEXT');
  ensureColumn('demands','source_list_id','TEXT');
  ensureColumn('demands','source_list_record_id','TEXT');
  ensureColumn('demands','source_list_title','TEXT');
  ensureColumn('demands','source_list_json','TEXT');
  ensureColumn('demands','source_companies_json','TEXT');
  ensureColumn('demands','seen_at','TEXT');
  try { db.run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_demands_source_ref ON demands(source,source_ref) WHERE source_ref IS NOT NULL AND source_ref<>''`); } catch {}
  ensureColumn('change_sets','demand_id','INTEGER');
  ensureColumn('change_sets','review1_at','TEXT');
  ensureColumn('change_sets','review2_at','TEXT');
  ensureColumn('change_sets','scan_json','TEXT');
  ensureColumn('change_sets','cache_json','TEXT');
  ensureColumn('change_sets','verified_at','TEXT');
  ensureColumn('change_sets','final_ack_at','TEXT');
  ensureColumn('change_sets','source_json','TEXT');
  ensureColumn('change_sets','proposed_json','TEXT');
  ensureColumn('change_sets','edit_json','TEXT');
  ensureColumn('change_sets','company_code','TEXT');
  ensureColumn('change_sets','destination_code','TEXT');
  ensureColumn('change_sets','season_code','TEXT');
  ensureColumn('tour_creations','company_code','TEXT');
  ensureColumn('tour_creations','destination_code','TEXT');
  ensureColumn('tour_creations','season_code','TEXT');
  try {
    const seenMigration = db.exec("SELECT value FROM app_config WHERE key='migration_seen_v0120'")[0]?.values?.[0]?.[0];
    if (!seenMigration) {
      db.run("UPDATE demands SET seen_at=COALESCE(seen_at,updated_at,created_at) WHERE source='slack'");
      db.run("INSERT OR REPLACE INTO app_config(key,value,updated_at) VALUES ('migration_seen_v0120','1',CURRENT_TIMESTAMP)");
    }
  } catch {}
  try {
    db.run(`INSERT OR IGNORE INTO demand_targets(demand_id,post_id,post_title,position,status,confirmed_at,completed_at)
      SELECT id,target_post_id,COALESCE(target_post_title,''),0,
        CASE WHEN status='done' THEN 'done' WHEN status='review' THEN 'review' ELSE 'confirmed' END,
        COALESCE(target_confirmed_at,CURRENT_TIMESTAMP),
        CASE WHEN status='done' THEN COALESCE(resolved_at,CURRENT_TIMESTAMP) ELSE NULL END
      FROM demands WHERE target_post_id IS NOT NULL AND target_post_id>0`);
  } catch {}

  const demandCount = db.exec('SELECT COUNT(*) AS total FROM demands')[0]?.values?.[0]?.[0] || 0;
  if (!demandCount && String(process.env.SEED_DEMO_DATA||'')==='1') {
    const d = db.prepare('INSERT INTO demands(company_code,destination_code,season_code,source,requester,title,body,type,status) VALUES (?,?,?,?,?,?,?,?,?)');
    d.run(['norte','serra','verao','demo','Exemplo','Demanda de exemplo','Criada apenas porque SEED_DEMO_DATA=1.','portfolio_update','new']);
    d.free();
  }
  persist();
  return db;
}

export function getDb() { if (!db) throw new Error('Banco nÃ£o inicializado'); return db; }

function tableColumns(table) {
  const stmt = getDb().prepare(`PRAGMA table_info(${table})`);
  const rows = rowsFrom(stmt);
  return new Set(rows.map(r => String(r.name)));
}
function ensureColumn(table, name, definition) {
  const cols = tableColumns(table);
  if (!cols.has(name)) getDb().run(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
}
export function all(sql, params = []) { const stmt = getDb().prepare(sql); stmt.bind(params); return rowsFrom(stmt); }
export function one(sql, params = []) { return all(sql, params)[0] || null; }
export function run(sql, params = []) {
  const stmt = getDb().prepare(sql); stmt.run(params); stmt.free();
  const id = getDb().exec('SELECT last_insert_rowid()')[0]?.values?.[0]?.[0] ?? null;
  persist(); return id;
}
export function getConfig(key, fallback = '') { return one('SELECT value FROM app_config WHERE key=?',[key])?.value ?? fallback; }
export function setConfig(key, value) {
  run(`INSERT INTO app_config(key,value,updated_at) VALUES (?,?,CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP`, [key, String(value ?? '')]);
}

