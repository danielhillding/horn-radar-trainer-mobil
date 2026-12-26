// Låset på en adress som andra kan öppna: simmen ligger krypterad, och lösenordet skrivs en gång per
// telefon. Utan lås (en vanlig byggd mapp) släpps filen igenom som den är.

import {$, el, key, store} from './core.js';

const MARK = 'HORNLAS1', ROUNDS = 600000;   // Samma tal i bygg.py

async function open(data, password) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const secret = await crypto.subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt: data.slice(8, 24), iterations: ROUNDS},
    material, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
  return crypto.subtle.decrypt({name: 'AES-GCM', iv: data.slice(24, 36)}, secret, data.slice(36));
}

/** Frågar tills lösenordet stämmer. */
function ask(data) {
  return new Promise(resolve => {
    const field = el('input', {type: 'password', autocomplete: 'current-password', autocapitalize: 'off', ariaLabel: 'Password', placeholder: 'Password'});
    const text = el('p', {}, 'This page is locked.');
    const attempt = async event => {
      event?.preventDefault();
      text.textContent = 'Checking';
      try {
        const sim = await open(data, field.value.trim());
        store.set('password', field.value.trim());
        form.remove();
        resolve(sim);
      } catch {
        text.textContent = 'Wrong password.';
        field.select();
      }
    };
    const form = el('form', {id: 'lock'}, text, field, key('Open', () => attempt(), 'primary'));
    form.addEventListener('submit', attempt);
    document.body.append(form);
  });
}

export async function unlock(buffer) {
  const data = new Uint8Array(buffer);
  if (new TextDecoder().decode(data.slice(0, 8)) !== MARK) return buffer;
  const known = store.get('password');
  if (known) try { return await open(data, known); } catch { /* Nytt lösenord */ }
  return ask(data);
}
