export const demoDepartments = [
  {
    id: 'demo-1',
    name: 'Departamento 1',
    tenant_name: 'Andrea Ruiz',
    expected_amount: 450,
    due_day: 5,
    tenant_id: 'demo-tenant',
  },
  {
    id: 'demo-2',
    name: 'Departamento 2',
    tenant_name: 'Mateo Cruz',
    expected_amount: 500,
    due_day: 5,
    tenant_id: 'demo-tenant-2',
  },
  {
    id: 'demo-3',
    name: 'Departamento 3',
    tenant_name: 'Lucia Mora',
    expected_amount: 475,
    due_day: 8,
    tenant_id: 'demo-tenant-3',
  },
];

export const demoRecords = [
  {
    id: 'record-1',
    department_id: 'demo-1',
    rent_month: new Date().toISOString().slice(0, 7),
    amount: 450,
    paid_at: new Date().toISOString().slice(0, 10),
    bank_reference: 'TRX-24891',
    notes: 'Transferencia Banco Pichincha',
    voucher_url: '',
    status: 'paid',
  },
];

export const demoProfile = {
  id: 'demo-admin',
  role: 'admin',
  display_name: 'Admin demo',
};
