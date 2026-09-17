import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Eye,
  FileUp,
  LogOut,
  Loader2,
  Mail,
  Plus,
  ReceiptText,
  Settings2,
  ShieldCheck,
  TriangleAlert,
  WalletCards,
  X,
} from 'lucide-react';
import { demoDepartments, demoProfile, demoRecords } from './data/demoData';
import { isSupabaseConfigured, storageBucket, supabase } from './lib/supabase';
import { formatCurrency, formatMonth, getCurrentMonth, getPaymentStatus } from './utils/date';

const statusMeta = {
  paid: {
    label: 'PAGADO',
    icon: CheckCircle2,
    dot: 'bg-emerald-500',
    text: 'text-emerald-700',
    panel: 'border-emerald-200 bg-emerald-50',
  },
  submitted: {
    label: 'EN REVISION',
    icon: ReceiptText,
    dot: 'bg-sky-500',
    text: 'text-sky-700',
    panel: 'border-sky-200 bg-sky-50',
  },
  pending: {
    label: 'PENDIENTE',
    icon: Clock3,
    dot: 'bg-amber-400',
    text: 'text-amber-700',
    panel: 'border-amber-200 bg-amber-50',
  },
  late: {
    label: 'ATRASADO',
    icon: TriangleAlert,
    dot: 'bg-red-500',
    text: 'text-red-700',
    panel: 'border-red-200 bg-red-50',
  },
};

const roleLabels = {
  admin: 'Admin',
  tenant: 'Inquilino',
};

const MAX_VOUCHER_SIZE_BYTES = 8 * 1024 * 1024;
const ALLOWED_VOUCHER_TYPES = ['image/png', 'image/jpeg', 'application/pdf'];

function cleanText(value, maxLength = 500) {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, maxLength);
}

function cleanOptionalText(value, maxLength = 500) {
  const cleaned = cleanText(value, maxLength);
  return cleaned || null;
}

function validateVoucherFile(file) {
  if (!file) {
    return '';
  }

  if (!ALLOWED_VOUCHER_TYPES.includes(file.type)) {
    return 'El comprobante debe ser PNG, JPG o PDF.';
  }

  if (file.size > MAX_VOUCHER_SIZE_BYTES) {
    return 'El comprobante no puede superar 8 MB.';
  }

  return '';
}

function App() {
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonth());
  const [departments, setDepartments] = useState(demoDepartments);
  const [records, setRecords] = useState(demoRecords);
  const [selectedDepartment, setSelectedDepartment] = useState(null);
  const [selectedVoucher, setSelectedVoucher] = useState(null);
  const [isDepartmentModalOpen, setIsDepartmentModalOpen] = useState(false);
  const [editingDepartment, setEditingDepartment] = useState(null);
  const [tenantProfiles, setTenantProfiles] = useState([]);
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(isSupabaseConfigured ? null : demoProfile);
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isSupabaseConfigured) {
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthLoading(false);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  const attachSignedVoucherUrls = useCallback(async (recordRows) => {
    return Promise.all(
      recordRows.map(async (record) => {
        if (!record.voucher_path) {
          return record;
        }

        const { data } = await supabase.storage
          .from(storageBucket)
          .createSignedUrl(record.voucher_path, 60 * 60);

        return {
          ...record,
          voucher_url: data?.signedUrl || record.voucher_url || '',
        };
      }),
    );
  }, []);

  const loadDashboard = useCallback(async (month) => {
    if (!isSupabaseConfigured) {
      setDepartments(demoDepartments);
      setRecords(demoRecords.filter((record) => record.rent_month === month));
      return;
    }

    setLoading(true);
    setError('');

    const [{ data: departmentRows, error: departmentError }, { data: recordRows, error: recordError }] =
      await Promise.all([
        supabase.from('departments').select('*').eq('active', true).order('name'),
        supabase.from('rent_records').select('*').eq('rent_month', month),
      ]);

    if (departmentError || recordError) {
      setError(departmentError?.message || recordError?.message || 'No se pudo cargar el tablero.');
    } else {
      setDepartments(departmentRows || []);
      const recordsWithVouchers = await attachSignedVoucherUrls(recordRows || []);
      setRecords(recordsWithVouchers);
    }

    setLoading(false);
  }, [attachSignedVoucherUrls]);

  useEffect(() => {
    if (!isSupabaseConfigured || session) {
      loadDashboard(selectedMonth);
    }
  }, [loadDashboard, selectedMonth, session]);

  useEffect(() => {
    async function loadProfile() {
      if (!isSupabaseConfigured || !session) {
        return;
      }

      const { data, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', session.user.id)
        .maybeSingle();

      if (profileError) {
        setError(profileError.message);
      }

      setProfile(data);
    }

    loadProfile();
  }, [session]);

  useEffect(() => {
    async function loadTenants() {
      if (!isSupabaseConfigured || profile?.role !== 'admin') {
        setTenantProfiles([]);
        return;
      }

      const { data, error: tenantsError } = await supabase
        .from('profiles')
        .select('id, display_name, role')
        .eq('role', 'tenant')
        .order('display_name');

      if (tenantsError) {
        setError(tenantsError.message);
      } else {
        setTenantProfiles(data || []);
      }
    }

    loadTenants();
  }, [profile]);

  const recordsByDepartment = useMemo(() => {
    return records.reduce((acc, record) => {
      acc[record.department_id] = record;
      return acc;
    }, {});
  }, [records]);

  const summary = useMemo(() => {
    const expected = departments.reduce((total, department) => total + Number(department.expected_amount || 0), 0);
    const collected = records
      .filter((record) => record.status === 'paid' || !record.status)
      .reduce((total, record) => total + Number(record.amount || 0), 0);
    const inReview = records
      .filter((record) => record.status === 'submitted')
      .reduce((total, record) => total + Number(record.amount || 0), 0);

    return {
      expected,
      collected,
      inReview,
      balance: expected - collected,
    };
  }, [departments, records]);

  async function handleSavePayment(formData) {
    const existingRecord = recordsByDepartment[formData.department_id];
    const department = departments.find((item) => item.id === formData.department_id);
    const userRole = profile?.role || 'tenant';
    const nextStatus = userRole === 'admin' ? 'paid' : 'submitted';

    if (!isSupabaseConfigured) {
      const localRecord = {
        ...existingRecord,
        ...formData,
        id: existingRecord?.id || crypto.randomUUID(),
        rent_month: selectedMonth,
        voucher_url: formData.file ? URL.createObjectURL(formData.file) : existingRecord?.voucher_url || '',
        status: nextStatus,
      };

      setRecords((current) => [
        ...current.filter((record) => record.department_id !== formData.department_id),
        localRecord,
      ]);
      setSelectedDepartment(null);
      return;
    }

    setLoading(true);
    setError('');

    let voucherUrl = existingRecord?.voucher_url || '';
    let voucherPath = existingRecord?.voucher_path || '';

    if (formData.file) {
      const fileError = validateVoucherFile(formData.file);

      if (fileError) {
        setError(fileError);
        setLoading(false);
        return;
      }

      const extension = formData.file.name.split('.').pop();
      voucherPath = `${session.user.id}/${formData.department_id}/${selectedMonth}/${crypto.randomUUID()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from(storageBucket)
        .upload(voucherPath, formData.file, { upsert: true });

      if (uploadError) {
        setError(uploadError.message);
        setLoading(false);
        return;
      }

      const { data } = await supabase.storage.from(storageBucket).createSignedUrl(voucherPath, 60 * 60);
      voucherUrl = data?.signedUrl || '';
    }

    const payload = {
      owner_id: department?.owner_id || session.user.id,
      department_id: formData.department_id,
      rent_month: selectedMonth,
      amount: Number(formData.amount),
      paid_at: formData.paid_at,
      bank_reference: cleanOptionalText(formData.bank_reference, 120),
      notes: cleanOptionalText(formData.notes, 500),
      voucher_url: voucherUrl,
      voucher_path: voucherPath,
      status: nextStatus,
      submitted_by: session.user.id,
      reviewed_by: userRole === 'admin' ? session.user.id : null,
    };

    const { error: saveError } = await supabase
      .from('rent_records')
      .upsert(payload, { onConflict: 'department_id,rent_month' });

    if (saveError) {
      setError(saveError.message);
    } else {
      await loadDashboard(selectedMonth);
      setSelectedDepartment(null);
    }

    setLoading(false);
  }

  async function handleConfirmPayment(record) {
    if (!isSupabaseConfigured) {
      setRecords((current) =>
        current.map((item) => (item.id === record.id ? { ...item, status: 'paid' } : item)),
      );
      return;
    }

    setLoading(true);
    setError('');

    const { error: updateError } = await supabase
      .from('rent_records')
      .update({
        status: 'paid',
        reviewed_by: session.user.id,
      })
      .eq('id', record.id);

    if (updateError) {
      setError(updateError.message);
    } else {
      await loadDashboard(selectedMonth);
    }

    setLoading(false);
  }

  async function handleSaveDepartment(formData) {
    const tenant = tenantProfiles.find((item) => item.id === formData.tenant_id);
    const payload = {
      tenant_id: formData.tenant_id || null,
      name: cleanText(formData.name, 80),
      tenant_name: cleanOptionalText(formData.tenant_name || tenant?.display_name, 80),
      expected_amount: Number(formData.expected_amount),
      due_day: Number(formData.due_day),
    };

    if (!isSupabaseConfigured) {
      setDepartments((current) => {
        if (formData.id) {
          return current.map((department) =>
            department.id === formData.id ? { ...department, ...payload } : department,
          );
        }

        return [
          ...current,
          {
            id: crypto.randomUUID(),
            ...payload,
          },
        ];
      });
      setEditingDepartment(null);
      setIsDepartmentModalOpen(false);
      return;
    }

    setLoading(true);
    setError('');

    const { error: saveDepartmentError } = formData.id
      ? await supabase
        .from('departments')
        .update(payload)
        .eq('id', formData.id)
      : await supabase
        .from('departments')
        .insert({
          owner_id: session.user.id,
          ...payload,
        });

    if (saveDepartmentError) {
      setError(saveDepartmentError.message);
    } else {
      await loadDashboard(selectedMonth);
      setEditingDepartment(null);
      setIsDepartmentModalOpen(false);
    }

    setLoading(false);
  }

  if (authLoading) {
    return (
      <main className="app-shell flex items-center justify-center px-4">
        <div className="glass-panel flex items-center gap-3 px-4 py-3">
          <Loader2 className="h-5 w-5 animate-spin text-taupe" />
          <span className="font-semibold">Cargando sesion...</span>
        </div>
      </main>
    );
  }

  if (isSupabaseConfigured && !session) {
    return <LoginScreen />;
  }

  if (isSupabaseConfigured && !profile) {
    return <MissingProfileScreen onSignOut={() => supabase.auth.signOut()} />;
  }

  return (
    <main className="app-shell">
      <section className="mx-auto flex w-full max-w-6xl flex-col gap-7 px-4 py-6 sm:px-6 lg:px-8">
        <header className="glass-panel flex flex-col gap-6 p-5 md:flex-row md:items-end md:justify-between lg:p-7">
          <div>
            <p className="section-title mb-2">RentaCobro</p>
            <h1 className="max-w-2xl text-3xl font-semibold leading-tight text-graphite sm:text-5xl">
              Cobros mensuales claros para tus propiedades
            </h1>
            <span className="mt-5 inline-flex items-center gap-2 rounded-lg border border-graphite/15 bg-white/70 px-3 py-2 text-sm font-semibold text-taupe shadow-sm">
              <ShieldCheck className="h-4 w-4" />
              {roleLabels[profile?.role] || 'Usuario'}
            </span>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            {isSupabaseConfigured && (
              <button
                className="btn-secondary h-12"
                type="button"
                onClick={() => supabase.auth.signOut()}
              >
                <LogOut className="h-4 w-4" />
                Salir
              </button>
            )}

            {profile?.role === 'admin' && (
              <button
                className="btn-primary h-12"
                type="button"
                onClick={() => {
                  setEditingDepartment(null);
                  setIsDepartmentModalOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Nueva propiedad
              </button>
            )}

            <label className="flex w-full flex-col gap-2 text-sm font-semibold text-taupe sm:w-60">
              Mes de consulta
              <span className="relative">
                <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-taupe" />
                <input
                  className="input pl-11 pr-3"
                  type="month"
                  value={selectedMonth}
                  onChange={(event) => setSelectedMonth(event.target.value)}
                />
              </span>
            </label>
          </div>
        </header>

        <section className="grid gap-4 sm:grid-cols-3">
          <SummaryTile icon={WalletCards} label="Total esperado" value={formatCurrency(summary.expected)} />
          <SummaryTile icon={Banknote} label="Recaudado" value={formatCurrency(summary.collected)} />
          <SummaryTile
            icon={ReceiptText}
            label={profile?.role === 'admin' ? 'En revision' : 'Por confirmar'}
            value={formatCurrency(profile?.role === 'admin' ? summary.inReview : summary.balance)}
          />
        </section>

        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold capitalize">{formatMonth(selectedMonth)}</h2>
              <p className="text-sm text-taupe">Estado de pagos y comprobantes centralizados</p>
            </div>
            {!isSupabaseConfigured && (
              <p className="rounded-lg border border-graphite/15 bg-white/55 px-3 py-2 text-sm text-taupe">
                Modo demo: conecta Supabase para persistir pagos y archivos.
              </p>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
              {error}
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-3">
            {departments.map((department) => {
              const record = recordsByDepartment[department.id];
              const status = getPaymentStatus(department, record, selectedMonth);

              return (
                <DepartmentCard
                  key={department.id}
                  department={department}
                  record={record}
                  status={status}
                  role={profile?.role}
                  onRegister={() => setSelectedDepartment(department)}
                  onViewVoucher={() => setSelectedVoucher(record)}
                  onConfirm={() => handleConfirmPayment(record)}
                  onEditDepartment={() => {
                    setEditingDepartment(department);
                    setIsDepartmentModalOpen(true);
                  }}
                />
              );
            })}
          </div>

          {departments.length === 0 && (
            <div className="rounded-lg border border-graphite/10 bg-white/55 px-4 py-8 text-center text-taupe">
              {profile?.role === 'admin'
                ? 'Aun no tienes propiedades registradas.'
                : 'Aun no tienes una propiedad asignada.'}
            </div>
          )}
        </section>
      </section>

      {isDepartmentModalOpen && (
        <DepartmentModal
          department={editingDepartment}
          loading={loading}
          tenants={tenantProfiles}
          onClose={() => {
            setEditingDepartment(null);
            setIsDepartmentModalOpen(false);
          }}
          onSave={handleSaveDepartment}
        />
      )}

      {selectedDepartment && (
        <PaymentModal
          department={selectedDepartment}
          month={selectedMonth}
          existingRecord={recordsByDepartment[selectedDepartment.id]}
          role={profile?.role}
          loading={loading}
          onClose={() => setSelectedDepartment(null)}
          onSave={handleSavePayment}
        />
      )}

      {selectedVoucher && (
        <VoucherModal record={selectedVoucher} onClose={() => setSelectedVoucher(null)} />
      )}
    </main>
  );
}

function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleLogin(event) {
    event.preventDefault();
    setLoading(true);
    setError('');

    const { error: loginError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (loginError) {
      setError(loginError.message);
    }

    setLoading(false);
  }

  return (
    <main className="app-shell flex items-center justify-center px-4">
      <form className="glass-panel w-full max-w-md p-6" onSubmit={handleLogin}>
        <div className="icon-box mb-6 h-12 w-12">
          <Mail className="h-6 w-6" />
        </div>
        <p className="section-title mb-2">RentaCobro</p>
        <h1 className="text-3xl font-semibold leading-tight">Acceso privado</h1>
        <p className="mt-2 text-sm leading-6 text-taupe">
          Ingresa con tu correo y contrasena. La app detectara automaticamente tu rol.
        </p>

        <label className="mt-6 flex flex-col gap-2 text-sm font-semibold text-taupe">
          Usuario o correo
          <input
            className="input"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </label>

        <label className="mt-4 flex flex-col gap-2 text-sm font-semibold text-taupe">
          Contrasena
          <input
            className="input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </label>

        {error && <p className="mt-3 text-sm font-semibold text-red-700">{error}</p>}

        <button
          className="btn-primary mt-5 w-full"
          type="submit"
          disabled={loading}
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          Iniciar sesion
        </button>
      </form>
    </main>
  );
}

function MissingProfileScreen({ onSignOut }) {
  return (
    <main className="app-shell flex items-center justify-center px-4">
      <section className="glass-panel w-full max-w-lg p-6">
        <div className="icon-box mb-5 h-12 w-12">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <p className="section-title mb-2">Perfil pendiente</p>
        <h1 className="text-3xl font-semibold leading-tight">Falta asignar un rol</h1>
        <p className="mt-3 text-sm leading-6 text-taupe">
          Este usuario ya puede iniciar sesion, pero todavia no tiene un perfil como admin o inquilino.
          Crea el registro en la tabla profiles desde Supabase y vuelve a entrar.
        </p>
        <button
          className="btn-primary mt-5"
          type="button"
          onClick={onSignOut}
        >
          <LogOut className="h-4 w-4" />
          Salir
        </button>
      </section>
    </main>
  );
}

function SummaryTile({ icon: Icon, label, value }) {
  return (
    <article className="glass-panel p-5 transition hover:-translate-y-0.5 hover:shadow-lift">
      <div className="icon-box mb-5">
        <Icon className="h-5 w-5" />
      </div>
      <p className="text-sm font-semibold text-taupe">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight text-graphite">{value}</p>
    </article>
  );
}

function DepartmentCard({ department, record, status, role, onRegister, onViewVoucher, onConfirm, onEditDepartment }) {
  const meta = statusMeta[status];
  const StatusIcon = meta.icon;
  const canConfirm = role === 'admin' && record?.status === 'submitted';
  const canRegisterPayment = role === 'admin' && !record;
  const tenantPaymentIsConfirmed = role === 'tenant' && (record?.status === 'paid' || (!record?.status && record));
  const primaryLabel = role === 'tenant'
    ? tenantPaymentIsConfirmed ? 'Pago confirmado' : record ? 'Actualizar comprobante' : 'Enviar comprobante'
    : 'Registrar pago';

  return (
    <article className={`overflow-hidden rounded-lg border shadow-soft transition hover:-translate-y-0.5 hover:shadow-lift ${meta.panel}`}>
      <div className="h-1.5 w-full bg-white/60">
        <div className={`h-full w-24 ${meta.dot}`} />
      </div>
      <div className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-taupe">{department.tenant_name || 'Sin arrendatario'}</p>
          <h3 className="mt-1 text-2xl font-semibold leading-tight text-graphite">{department.name}</h3>
        </div>
        <span className={`shrink-0 flex items-center gap-2 rounded-lg bg-white/75 px-3 py-2 text-xs font-bold shadow-sm ${meta.text}`}>
          <StatusIcon className="h-4 w-4" />
          <span className={`h-2.5 w-2.5 rounded-full ${meta.dot}`} />
          {meta.label}
        </span>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 text-sm">
        <Info label="Renta" value={formatCurrency(department.expected_amount)} />
        <Info label="Dia corte" value={`${department.due_day}`} />
        <Info label={record?.status === 'submitted' ? 'Reportado' : 'Cobrado'} value={record ? formatCurrency(record.amount) : '$0.00'} />
        <Info label="Fecha pago" value={record?.paid_at || '-'} />
      </div>

      {record?.bank_reference && (
        <p className="mt-4 rounded-lg border border-white/50 bg-white/55 px-3 py-2 text-sm font-medium text-taupe">
          Ref. {record.bank_reference}
        </p>
      )}

      <div className="mt-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {role === 'admin' && (
          <button
            className="btn-secondary"
            type="button"
            onClick={onEditDepartment}
          >
            <Settings2 className="h-4 w-4" />
            Asignar
          </button>
        )}
        {(role === 'tenant' || canRegisterPayment) && (
          <button
            className="btn-primary"
            type="button"
            onClick={onRegister}
            disabled={tenantPaymentIsConfirmed}
          >
            <FileUp className="h-4 w-4" />
            {primaryLabel}
          </button>
        )}
        {canConfirm && (
          <button
            className="focus-ring inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800"
            type="button"
            onClick={onConfirm}
          >
            <CheckCircle2 className="h-4 w-4" />
            Confirmar
          </button>
        )}
        <button
          className="btn-secondary"
          type="button"
          onClick={onViewVoucher}
          disabled={!record?.voucher_url}
        >
          <Eye className="h-4 w-4" />
          Comprobante
        </button>
      </div>
      </div>
    </article>
  );
}

function Info({ label, value }) {
  return (
    <div className="rounded-lg border border-white/50 bg-white/55 px-3 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-taupe">{label}</p>
      <p className="mt-1 font-semibold text-graphite">{value}</p>
    </div>
  );
}

function DepartmentModal({ department, loading, tenants, onClose, onSave }) {
  const [name, setName] = useState(department?.name || '');
  const [tenantId, setTenantId] = useState(department?.tenant_id || '');
  const [tenantName, setTenantName] = useState(department?.tenant_name || '');
  const [expectedAmount, setExpectedAmount] = useState(department?.expected_amount || '');
  const [dueDay, setDueDay] = useState(department?.due_day || '5');
  const isEditing = Boolean(department);

  function handleTenantChange(nextTenantId) {
    setTenantId(nextTenantId);
    const tenant = tenants.find((item) => item.id === nextTenantId);
    setTenantName(tenant?.display_name || '');
  }

  function handleSubmit(event) {
    event.preventDefault();
    onSave({
      id: department?.id,
      name: cleanText(name, 80),
      tenant_id: tenantId,
      tenant_name: cleanOptionalText(tenantName, 80),
      expected_amount: expectedAmount,
      due_day: dueDay,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-graphite/45 p-3 backdrop-blur-sm sm:items-center sm:justify-center">
      <form className="glass-panel w-full max-w-lg bg-linen/95 p-5" onSubmit={handleSubmit}>
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="section-title">Admin</p>
            <h2 className="mt-1 text-2xl font-semibold text-graphite">
              {isEditing ? 'Editar propiedad' : 'Nueva propiedad'}
            </h2>
          </div>
          <button
            className="btn-secondary h-10 w-10 px-0"
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <Field label="Nombre de la propiedad">
          <input
            className="input"
            placeholder="Departamento 2"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Renta mensual">
            <input
              className="input"
              min="0"
              step="0.01"
              type="number"
              value={expectedAmount}
              onChange={(event) => setExpectedAmount(event.target.value)}
              required
            />
          </Field>
          <Field label="Dia de corte">
            <input
              className="input"
              max="31"
              min="1"
              type="number"
              value={dueDay}
              onChange={(event) => setDueDay(event.target.value)}
              required
            />
          </Field>
        </div>

        <Field label="Inquilino asignado">
          <select
            className="input"
            value={tenantId}
            onChange={(event) => handleTenantChange(event.target.value)}
          >
            <option value="">Sin asignar</option>
            {tenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>
                {tenant.display_name || tenant.id}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Nombre visible del inquilino">
          <input
            className="input"
            placeholder="Nombre que vera el dueno"
            type="text"
            value={tenantName}
            onChange={(event) => setTenantName(event.target.value)}
          />
        </Field>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            className="btn-secondary"
            type="button"
            onClick={onClose}
          >
            Cancelar
          </button>
          <button
            className="btn-primary"
            type="submit"
            disabled={loading}
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {isEditing ? 'Guardar cambios' : 'Guardar propiedad'}
          </button>
        </div>
      </form>
    </div>
  );
}

function PaymentModal({ department, month, existingRecord, role, loading, onClose, onSave }) {
  const [amount, setAmount] = useState(existingRecord?.amount || department.expected_amount || '');
  const [paidAt, setPaidAt] = useState(existingRecord?.paid_at || new Date().toISOString().slice(0, 10));
  const [bankReference, setBankReference] = useState(existingRecord?.bank_reference || '');
  const [notes, setNotes] = useState(existingRecord?.notes || '');
  const [file, setFile] = useState(null);
  const isTenant = role === 'tenant';

  function handleSubmit(event) {
    event.preventDefault();
    onSave({
      department_id: department.id,
      amount,
      paid_at: paidAt,
      bank_reference: cleanOptionalText(bankReference, 120),
      notes: cleanOptionalText(notes, 500),
      file,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-graphite/45 p-3 backdrop-blur-sm sm:items-center sm:justify-center">
      <form className="glass-panel w-full max-w-lg bg-linen/95 p-5" onSubmit={handleSubmit}>
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="section-title">{month}</p>
            <h2 className="mt-1 text-2xl font-semibold text-graphite">{department.name}</h2>
          </div>
          <button
            className="btn-secondary h-10 w-10 px-0"
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={isTenant ? 'Monto pagado' : 'Monto cobrado'}>
            <input
              className="input"
              min="0"
              step="0.01"
              type="number"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              required
            />
          </Field>
          <Field label="Fecha de pago">
            <input
              className="input"
              type="date"
              value={paidAt}
              onChange={(event) => setPaidAt(event.target.value)}
              required
            />
          </Field>
        </div>

        <Field label="Referencia bancaria">
          <input
            className="input"
            placeholder="Numero de transaccion"
            type="text"
            value={bankReference}
            onChange={(event) => setBankReference(event.target.value)}
          />
        </Field>

        <Field label="Notas">
          <textarea
            className="input min-h-24 resize-none py-3"
            placeholder="Banco, titular, observaciones..."
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </Field>

        <Field label="Comprobante">
          <input
            className="input file:mr-3 file:rounded-lg file:border-0 file:bg-graphite file:px-3 file:py-2 file:text-sm file:font-semibold file:text-linen"
            accept="image/png,image/jpeg,application/pdf"
            type="file"
            onChange={(event) => setFile(event.target.files?.[0] || null)}
          />
        </Field>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            className="btn-secondary"
            type="button"
            onClick={onClose}
          >
            Cancelar
          </button>
          <button
            className="btn-primary"
            type="submit"
            disabled={loading}
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {isTenant ? 'Enviar comprobante' : 'Guardar cobro'}
          </button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="mt-4 flex flex-col gap-2 text-sm font-semibold text-taupe">
      {label}
      {children}
    </label>
  );
}

function VoucherModal({ record, onClose }) {
  const isPdf = record.voucher_url?.toLowerCase().includes('.pdf');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-graphite/45 p-3 backdrop-blur-sm">
      <div className="glass-panel max-h-[92vh] w-full max-w-3xl overflow-hidden bg-linen/95">
        <div className="flex items-center justify-between gap-3 border-b border-graphite/10 p-4">
          <div>
            <h2 className="text-lg font-semibold text-graphite">Comprobante</h2>
            <p className="text-sm text-taupe">{record.paid_at} · {formatCurrency(record.amount)}</p>
          </div>
          <button
            className="btn-secondary h-10 w-10 px-0"
            type="button"
            onClick={onClose}
            aria-label="Cerrar comprobante"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="max-h-[75vh] overflow-auto p-4">
          {isPdf ? (
            <iframe className="h-[70vh] w-full rounded-lg border border-graphite/10 bg-white" src={record.voucher_url} title="Comprobante PDF" />
          ) : (
            <img className="mx-auto max-h-[70vh] rounded-lg object-contain" src={record.voucher_url} alt="Comprobante de pago" />
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
