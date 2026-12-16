export function getCurrentMonth() {
  return new Date().toISOString().slice(0, 7);
}

export function formatMonth(month) {
  const [year, monthIndex] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('es-EC', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(year, monthIndex - 1, 1));
}

export function getPaymentStatus(department, record, month) {
  if (record?.status === 'rejected') return 'rejected';
  if (record?.status === 'paid' || (!record?.status && record)) {
    return 'paid';
  }

  if (record?.status === 'submitted') {
    return 'submitted';
  }

  if (!department.tenant_id && !record) {
    return 'vacant';
  }

  const [year, monthIndex] = month.split('-').map(Number);
  const dueDate = new Date(year, monthIndex - 1, Number(department.due_day || 1), 23, 59, 59);
  const now = new Date();

  return now > dueDate ? 'late' : 'pending';
}

export function formatCurrency(value) {
  return new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
  }).format(Number(value || 0));
}
