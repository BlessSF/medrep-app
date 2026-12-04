'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Layout from '../../../components/Layout';
import RequireAuth from '../../../components/RequireAuth';
import { Banner } from '../../../components/ui';
import api, { ApiError } from '../../../api/client';
import { IconKey, IconTrash, IconTick, IconX, IconPlus } from '../../../components/icons';

function UsersPage() {
  const [users, setUsers] = useState<any[]>([]);
  const [currentUsername, setCurrentUsername] = useState('');
  const [msg, setMsg] = useState<{ text: string; kind: 'success' | 'error' } | null>(null);
  const [newUser, setNewUser] = useState({ new_username: '', new_password: '', new_role: 'cashier' });
  const [pwUser, setPwUser] = useState<string | null>(null);
  const [pwValue, setPwValue] = useState('');

  async function load() {
    const r = await api.get('/users/index.php');
    setUsers(r.users);
    setCurrentUsername(r.current_username);
  }
  useEffect(() => { load(); }, []);

  async function addUser(e: FormEvent) {
    e.preventDefault();
    try {
      const r = await api.post('/users/index.php', { action: 'add', ...newUser });
      setMsg({ text: r.message, kind: 'success' });
      setNewUser({ new_username: '', new_password: '', new_role: 'cashier' });
      load();
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.message : 'Failed to add user.', kind: 'error' });
    }
  }

  async function deleteUser(username: string) {
    if (!confirm(`Delete user "${username}"?`)) return;
    try {
      const r = await api.post('/users/index.php', { action: 'delete', delete_username: username });
      setMsg({ text: r.message, kind: 'success' });
      load();
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.message : 'Failed to delete user.', kind: 'error' });
    }
  }

  async function changePassword(username: string) {
    try {
      const r = await api.post('/users/index.php', { action: 'change_password', change_password_username: username, new_password: pwValue });
      setMsg({ text: r.message, kind: 'success' });
      setPwUser(null);
      setPwValue('');
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.message : 'Failed to change password.', kind: 'error' });
    }
  }

  return (
    <Layout>
      <div className="mr">
        <div className="mr-head">
          <div>
            <h1>Users</h1>
            <p>{users.length} account{users.length === 1 ? '' : 's'} can sign in to this branch.</p>
          </div>
        </div>
        <Banner message={msg?.text || ''} kind={msg?.kind || 'success'} />

        <form onSubmit={addUser} className="mr-panel mr-form">
          <label>Username
            <input className="mr-in" value={newUser.new_username} onChange={(e) => setNewUser((f) => ({ ...f, new_username: e.target.value }))} required />
          </label>
          <label>Password
            <input className="mr-in" type="password" value={newUser.new_password} onChange={(e) => setNewUser((f) => ({ ...f, new_password: e.target.value }))} required />
          </label>
          <label>Role
            <select className="mr-in" value={newUser.new_role} onChange={(e) => setNewUser((f) => ({ ...f, new_role: e.target.value }))}>
              <option value="cashier">Cashier</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <button className="mr-btn solid" type="submit"><IconPlus /> Add user</button>
        </form>

        <div className="mr-panel mr-wrap">
          <table className="mr-table">
            <thead><tr><th>Username</th><th>Role</th><th className="r">Actions</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.username}>
                  <td>
                    <b style={{ fontWeight: 650, textTransform: 'capitalize' }}>{u.username}</b>
                    {u.username === currentUsername && <span className="mr-muted"> (you)</span>}
                  </td>
                  <td><span className={`mr-tag ${u.role}`}>{u.role}</span></td>
                  <td>
                    <div className="mr-row-actions">
                      {pwUser === u.username ? (
                        <form className="mr-rename" onSubmit={(e) => { e.preventDefault(); changePassword(u.username); }}>
                          <input type="password" placeholder="New password" aria-label="New password" value={pwValue} onChange={(e) => setPwValue(e.target.value)} autoFocus required />
                          <button type="submit" className="mr-ib ok" title="Save password" aria-label="Save password"><IconTick /></button>
                          <button type="button" className="mr-ib" title="Cancel" aria-label="Cancel" onClick={() => { setPwUser(null); setPwValue(''); }}><IconX /></button>
                        </form>
                      ) : (
                        <button className="mr-ib" title="Change password" aria-label={`Change password for ${u.username}`} onClick={() => { setPwUser(u.username); setPwValue(''); }}>
                          <IconKey />
                        </button>
                      )}
                      {u.username !== currentUsername && pwUser !== u.username && (
                        <button className="mr-ib danger" title="Delete user" aria-label={`Delete ${u.username}`} onClick={() => deleteUser(u.username)}>
                          <IconTrash />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Layout>
  );
}

export default function Page() {
  return (
    <RequireAuth role="admin">
      <UsersPage />
    </RequireAuth>
  );
}