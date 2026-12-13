// Google Sheets en direct, avec le jeton du visiteur : Google applique les droits de partage.
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

export function sheetsApi(token, fetchFn = (...a) => fetch(...a)) {
  async function call(url, method = 'GET', body) {
    const response = await fetchFn(url, {
      method,
      headers: { Authorization: `Bearer ${token()}`, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error(json.error?.message ?? `Erreur Google ${response.status}`), { status: response.status });
    }
    return json;
  }
  const values = (id, range) => `${SHEETS}/${id}/values/${encodeURIComponent(range)}`;

  return {
    async get(id, range) {
      return (await call(values(id, range))).values ?? [];
    },
    async update(id, data) {
      await call(`${SHEETS}/${id}/values:batchUpdate`, 'POST', { valueInputOption: 'RAW', data });
    },
    async append(id, tab, row) {
      const json = await call(`${values(id, `'${tab}'!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, 'POST', { values: [row] });
      return Number(/![A-Z]+(\d+)/.exec(json.updates.updatedRange)[1]);
    },
    async create(title, tabs) {
      const json = await call(SHEETS, 'POST', {
        properties: { title, locale: 'fr_CA' },
        sheets: Object.keys(tabs).map((name) => ({ properties: { title: name, gridProperties: { frozenRowCount: 1 } } })),
      });
      await this.update(json.spreadsheetId, Object.entries(tabs).map(([name, rows]) => ({ range: `'${name}'!A1`, values: rows })));
      return json.spreadsheetId;
    },
    async info(id) {
      const meta = await call(`${SHEETS}/${id}?fields=properties.title`);
      let canEdit = true;
      try {
        canEdit = (await call(`https://www.googleapis.com/drive/v3/files/${id}?fields=capabilities(canEdit)&supportsAllDrives=true`)).capabilities.canEdit;
      } catch { /* API Drive non activée : on le saura à la première écriture */ }
      return { title: meta.properties.title, canEdit };
    },
  };
}
