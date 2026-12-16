import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Eye,
  EyeOff,
  Building2,
  FileUp,
  LogOut,
  Loader2,
  LockKeyhole,
  LayoutDashboard,
  UserRound,
  Menu,
  Plus,
  ReceiptText,
  Settings2,
  ShieldCheck,
  TriangleAlert,
  Users,
  WalletCards,
  X,
} from 'lucide-react';
import { demoDepartments, demoProfile, demoRecords } from './data/demoData';
import { isOperatorRoute, isSupabaseConfigured, signOut, storageBucket, supabase } from './lib/supabase';
import { formatCurrency, formatMonth, getCurrentMonth, getPaymentStatus } from './utils/date';
import { tenantIdPattern, tenantLoginEmail } from '../supabase/functions/_shared/tenant-login';

const statusMeta = {
  rejected: { label: 'CORRECCIÓN PENDIENTE', icon: TriangleAlert, text: 'text-red-800', panel: 'border-red-200 bg-red-50' },
  vacant: {
    label: 'VACANTE',
    icon: Building2,
    text: 'text-graphite',
    panel: 'border-graphite/15 bg-linen/45',
  },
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

const paymentMethods = {
  cash: 'Efectivo',
  deposit: 'Depósito bancario',
  transfer: 'Transferencia',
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
  const [paymentToConfirm, setPaymentToConfirm] = useState(null);
  const [confirmationError, setConfirmationError] = useState('');
  const [isDepartmentModalOpen, setIsDepartmentModalOpen] = useState(false);
  const [editingDepartment, setEditingDepartment] = useState(null);
  const [assigningTenant, setAssigningTenant] = useState(false);
  const [departmentError, setDepartmentError] = useState('');
  const [tenantProfiles, setTenantProfiles] = useState([]);
  const [editingTenant, setEditingTenant] = useState(null);
  const [isTenantFormOpen, setIsTenantFormOpen] = useState(false);
  const [tenantNotice, setTenantNotice] = useState('');
  const [tenantSearch, setTenantSearch] = useState('');
  const [dashboardView, setDashboardView] = useState('overview');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [reviewRows, setReviewRows] = useState([]);
  const [reviewCount, setReviewCount] = useState(null);
  const [historyRows, setHistoryRows] = useState([]);
  const [occupancies, setOccupancies] = useState([]);
  const [historyFilter, setHistoryFilter] = useState('');
  const [returnReason, setReturnReason] = useState(null);
  const [resetTenant, setResetTenant] = useState(null);
  const [changePassword, setChangePassword] = useState(false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [session, setSession] = useState(null);
  const [profileResult, setProfileResult] = useState(null);
  const userId = session?.user.id;
  const currentProfileResult = profileResult?.userId === userId ? profileResult : null;
  const profile = isSupabaseConfigured ? currentProfileResult?.data : demoProfile;
  const [operatorAccess, setOperatorAccess] = useState(null);
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!userId) return;
    let active = true;
    supabase.from('platform_operators').select('user_id').eq('user_id', userId).maybeSingle()
      .then(({ data, error }) => {
        if (active) setOperatorAccess({ userId, allowed: Boolean(data), error: Boolean(error) });
      });
    return () => { active = false; };
  }, [userId]);

  const currentOperatorAccess = operatorAccess?.userId === userId ? operatorAccess : null;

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

  const loadReview = useCallback(async () => {
    const { data, error: queryError } = await supabase.from('rent_records')
      .select('*, departments(name)').eq('status', 'submitted').order('rent_month');
    if (queryError) setError(queryError.message);
    else setReviewRows(await attachSignedVoucherUrls(data));
  }, [attachSignedVoucherUrls]);

  const loadReviewCount = useCallback(async (ownerId, signal) => {
    const { count, error: countError } = await supabase.from('rent_records')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', ownerId).eq('status', 'submitted').abortSignal(signal);
    if (!countError && !signal.aborted) setReviewCount({ ownerId, count });
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !userId || profile?.role !== 'admin') return;
    const controller = new AbortController();
    const refresh = () => loadReviewCount(userId, controller.signal);
    refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [userId, profile?.role, dashboardView, loadReviewCount]);

  useEffect(() => {
    setReviewRows([]);
    setHistoryRows([]);
    setOccupancies([]);
    setResetTenant(null);
    setChangePassword(false);
    setPaymentToConfirm(null);
    setSelectedVoucher(null);
  }, [userId]);

  useEffect(() => {
    if (!isSupabaseConfigured || !userId || !profile) return;
    if (dashboardView === 'review' && profile.role === 'admin') loadReview();
    if (dashboardView === 'history') {
      let cancelled = false;
      Promise.all([
        supabase.from('rent_records').select('*, departments(name)').order('rent_month', { ascending: false }),
        profile.role === 'admin'
          ? supabase.from('department_occupancies').select('*, departments(name)').order('started_at', { ascending: false })
          : { data: [], error: null },
      ]).then(async ([payments, assignments]) => {
        const rows = await attachSignedVoucherUrls(payments.data ?? []);
        if (cancelled) return;
        setHistoryRows(rows);
        setOccupancies(assignments.data ?? []);
        if (payments.error || assignments.error) setError('No se pudo cargar el historial completo.');
      });
      return () => { cancelled = true; };
    }
  }, [dashboardView, profile, userId, loadReview, attachSignedVoucherUrls]);

  useEffect(() => {
    if (!isSupabaseConfigured || session) {
      loadDashboard(selectedMonth);
    }
  }, [loadDashboard, selectedMonth, session]);

  useEffect(() => {
    let cancelled = false;
    async function loadProfile() {
      if (!isSupabaseConfigured || !userId) {
        setProfileResult(null);
        return;
      }

      const { data, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (!cancelled) {
        setProfileResult({ userId, data, error: profileError });
      }
    }

    loadProfile();
    return () => { cancelled = true; };
  }, [userId]);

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
    const expected = departments.reduce((total, department) => {
      const record = recordsByDepartment[department.id];
      if (!department.tenant_id && !record) return total;
      return total + Number(department.tenant_id ? department.expected_amount ?? 0 : record.amount ?? 0);
    }, 0);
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
  }, [departments, records, recordsByDepartment]);

  async function handleSavePayment(formData) {
    const existingRecord = recordsByDepartment[formData.department_id];
    const department = departments.find((item) => item.id === formData.department_id);
    const userRole = profile?.role || 'tenant';
    const nextStatus = userRole === 'admin' ? 'paid' : 'submitted';
    const paymentAmount = userRole === 'tenant' ? existingRecord?.amount ?? department?.expected_amount : formData.amount;
    const paymentDate = userRole === 'tenant'
      ? existingRecord?.paid_at ?? new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Guayaquil' }).format(new Date())
      : formData.paid_at;

    if (!isSupabaseConfigured) {
      const localRecord = {
        ...existingRecord,
        ...formData,
        amount: Number(paymentAmount),
        paid_at: paymentDate,
        payment_method: userRole === 'tenant' ? 'transfer' : formData.payment_method,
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

    const voucherUrl = existingRecord?.voucher_url || '';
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

    }

    const payload = {
      owner_id: department?.owner_id || session.user.id,
      department_id: formData.department_id,
      rent_month: selectedMonth,
      amount: Number(paymentAmount),
      paid_at: paymentDate,
      payment_method: userRole === 'tenant' ? 'transfer' : formData.payment_method,
      bank_reference: cleanOptionalText(formData.bank_reference, 120),
      notes: cleanOptionalText(formData.notes, 500),
      voucher_url: voucherPath ? null : voucherUrl || null,
      voucher_path: voucherPath || null,
      status: nextStatus,
      submitted_by: session.user.id,
      reviewed_by: userRole === 'admin' ? session.user.id : null,
    };

    const rentRecords = supabase.from('rent_records');
    const { error: saveError } = userRole === 'tenant' && existingRecord
      ? await rentRecords.update(payload).eq('id', existingRecord.id).in('status', ['submitted', 'rejected']).select('id').single()
      : await rentRecords.insert(payload);

    if (saveError) {
      setError(saveError.message);
    } else {
      await loadDashboard(selectedMonth);
      setSelectedDepartment(null);
    }

    setLoading(false);
  }

  async function handleConfirmPayment(record, reason = null) {
    setConfirmationError('');
    if (!isSupabaseConfigured) {
      setRecords((current) =>
        current.map((item) => (item.id === record.id ? { ...item, status: 'paid' } : item)),
      );
      setPaymentToConfirm(null);
      return;
    }

    setLoading(true);
    setError('');

    const { data: updatedPayment, error: updateError } = await supabase
      .from('rent_records')
      .update({
        status: reason ? 'rejected' : 'paid',
        rejection_reason: reason,
        reviewed_by: session.user.id,
      })
      .eq('id', record.id)
      .eq('status', 'submitted')
      .select('id')
      .maybeSingle();

    if (updateError) {
      setConfirmationError('No se pudo confirmar el pago. Inténtalo de nuevo.');
    } else {
      await loadDashboard(selectedMonth);
      if (dashboardView === 'review') await loadReview();
      await loadReviewCount(session.user.id, new AbortController().signal);
      if (updatedPayment) setPaymentToConfirm(null);
      else setConfirmationError('Este pago ya no está en revisión. Cierra esta ventana y revisa su estado.');
    }

    setLoading(false);
  }

  async function handleSaveDepartment(formData) {
    const tenant = tenantProfiles.find((item) => item.id === formData.tenant_id);
    if (assigningTenant && formData.tenant_id && !tenant) {
      setDepartmentError('El perfil seleccionado ya no está disponible. Vuelve a cargar la lista de inquilinos.');
      return;
    }
    const payload = {
      ...(assigningTenant ? {
        tenant_id: tenant?.id ?? null,
        tenant_name: cleanOptionalText(tenant?.display_name, 80),
      } : {
      name: cleanText(formData.name, 80),
      expected_amount: Number(formData.expected_amount),
      due_day: Number(formData.due_day),
      }),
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
      setDepartmentError(saveDepartmentError.code === '23503' && saveDepartmentError.message.includes('departments_tenant_id_fkey')
        ? 'No se pudo vincular al inquilino. Revisa que su perfil exista y que la propiedad esté configurada para vincularse a profiles.'
        : saveDepartmentError.message);
    } else {
      setDepartmentError('');
      await loadDashboard(selectedMonth);
      setEditingDepartment(null);
      setIsDepartmentModalOpen(false);
    }

    setLoading(false);
  }

  if (authLoading || (!isOperatorRoute && isSupabaseConfigured && userId
    && (!currentProfileResult || !currentOperatorAccess))) {
    return (
      <main className="login-brand relative isolate grid min-h-dvh place-items-center overflow-hidden bg-graphite px-6 py-10 text-linen">
        <div className="flex w-full max-w-xs flex-col items-center text-center" role="status">
          <BrandMark large />
          <p className="mt-5 font-serif text-4xl tracking-tight">RentaCobro</p>
          <p className="mt-2 text-sm text-khaki">{authLoading ? 'Cargando sesión…' : 'Cargando tu perfil…'}</p>
          <div className="mt-6 h-1 w-28 overflow-hidden rounded-full bg-linen/20" aria-hidden="true">
            <div className="session-loading-bar h-full w-2/5 rounded-full bg-linen" />
          </div>
        </div>
      </main>
    );
  }

  if (isSupabaseConfigured && !session) {
    return <LoginScreen operator={isOperatorRoute} />;
  }

  if (!isOperatorRoute && currentOperatorAccess?.allowed) {
    return <LoginScreen key="customer-login" />;
  }

  if (!isOperatorRoute && isSupabaseConfigured && !profile) {
    return <MissingProfileScreen loadFailed={Boolean(currentProfileResult?.error)} onSignOut={signOut} />;
  }
  if (!isOperatorRoute && profile?.suspended) {
    return <main className="dashboard-shell grid min-h-dvh place-items-center p-6">
      <section className="glass-panel max-w-md p-7">
        <h1 className="font-serif text-3xl">Acceso suspendido</h1>
        <p className="mt-3 text-taupe">Contacta al operador de RentaCobro para revisar tu acceso.</p>
        <button className="btn-secondary mt-5" onClick={signOut}>Salir</button>
      </section>
    </main>;
  }
  if (isOperatorRoute) {
    const access = userId && operatorAccess?.userId === userId ? operatorAccess : null;
    return <main className="dashboard-shell min-h-dvh">
      <header className="bg-graphite text-linen">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="flex items-center gap-3 font-semibold"><BrandMark /> RentaCobro</div>
          <div className="flex flex-wrap gap-2">
            <a className="btn-secondary" href="/">Ir a RentaCobro</a>
            {session && <button className="btn-secondary" onClick={signOut}>Salir</button>}
          </div>
        </div>
      </header>
      <section className="mx-auto max-w-6xl px-5 py-8">
        <h1 className="mb-6 font-serif text-4xl">Panel de operador</h1>
        {access?.allowed ? <OperatorPanel operatorId={userId} /> : (
          <p className="glass-panel p-5" role="status">
            {!userId ? 'El panel requiere una cuenta de operador.' : !access ? 'Verificando acceso…'
              : access.error ? 'No se pudo verificar el acceso. Recarga la página.'
              : 'Tu cuenta no tiene permiso de operador.'}
          </p>
        )}
      </section>
    </main>;
  }

  const isAdmin = profile?.role === 'admin';
  const navigation = isAdmin
    ? [
      { id: 'overview', label: 'Resumen', icon: LayoutDashboard },
      { id: 'properties', label: 'Propiedades', icon: Building2 },
      ...(isSupabaseConfigured ? [
        { id: 'review', label: 'Pagos en revisión', icon: ReceiptText },
        { id: 'history', label: 'Historial', icon: Clock3 },
      ] : []),
      ...(isSupabaseConfigured ? [{ id: 'tenants', label: 'Inquilinos', icon: Users }] : []),
    ]
    : [{ id: 'overview', label: 'Mis pagos', icon: ReceiptText }, { id: 'history', label: 'Historial', icon: Clock3 }];
  const activeView = navigation.find(({ id }) => id === dashboardView) ?? navigation[0];
  const matchingTenants = tenantProfiles.filter(({ display_name }) =>
    (display_name ?? '').toLocaleLowerCase('es').includes(tenantSearch.trim().toLocaleLowerCase('es')),
  );

  return (
    <div className="app-shell dashboard-shell lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="dashboard-sidebar flex flex-col bg-graphite text-linen lg:sticky lg:top-0 lg:h-dvh">
        <div className="flex items-center justify-between gap-3 px-4 py-4 lg:px-5 lg:py-6">
          <div className="flex items-center gap-3 text-xl font-semibold tracking-tight">
            <BrandMark />
            RentaCobro
          </div>
          <button
            className="rounded-lg border border-linen/30 p-2.5 lg:hidden"
            type="button"
            aria-expanded={navigationOpen}
            aria-controls="dashboard-menu"
            aria-label={navigationOpen ? 'Cerrar menú' : 'Abrir menú'}
            onClick={() => setNavigationOpen(!navigationOpen)}
          >
            {navigationOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        <div id="dashboard-menu" className={`${navigationOpen ? 'flex' : 'hidden'} flex-1 flex-col gap-5 px-4 pb-4 lg:flex lg:px-5 lg:pb-6`}>
          <nav aria-label="Panel de RentaCobro" className="grid gap-1 border-t border-linen/15 pt-4">
            {navigation.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={activeView.id === id ? 'page' : undefined}
                className="dashboard-nav-item"
                onClick={() => {
                  setDashboardView(id);
                  setNavigationOpen(false);
                }}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">{label}</span>
                {id === 'review' && reviewCount?.ownerId === userId && reviewCount.count > 0 && (
                  <span className="inline-flex min-w-6 shrink-0 items-center justify-center rounded-full bg-khaki px-1.5 py-0.5 text-xs font-bold tabular-nums text-graphite"
                    aria-label={`${reviewCount.count} por revisar`}>
                    {reviewCount.count}
                  </span>
                )}
              </button>
            ))}
          </nav>
          {profile?.role === 'tenant' ? (
            <details className="group mt-auto flex flex-col border-t border-linen/15 pt-3">
              <summary className="dashboard-nav-item list-none cursor-pointer [&::-webkit-details-marker]:hidden">
                <UserRound className="h-5 w-5" aria-hidden="true" />
                <span className="flex-1">Mi cuenta</span>
                <span className="transition group-open:rotate-45" aria-hidden="true">+</span>
              </summary>
              <div className="mt-2 grid gap-1 rounded-xl border border-linen/20 p-1">
                <button className="dashboard-nav-item" type="button" onClick={(event) => {
                  event.currentTarget.closest('details').open = false;
                  setChangePassword(true);
                }}>
                  <LockKeyhole className="h-4 w-4 shrink-0" aria-hidden="true" /> Cambiar contraseña
                </button>
                <button className="dashboard-nav-item" type="button" onClick={signOut}>
                  <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" /> Salir
                </button>
              </div>
            </details>
          ) : <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-linen/15 pt-4">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-linen">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {roleLabels[profile?.role] || 'Usuario'}
            </span>
            {isSupabaseConfigured && (
              <button className="btn-secondary" type="button" onClick={signOut}>
                <LogOut className="h-4 w-4" /> Salir
              </button>
            )}
          </div>}
        </div>
      </aside>
      <main className="mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-7 px-4 py-6 sm:px-6 lg:px-8 lg:py-10">
        <header className="flex flex-col gap-5 border-b border-graphite/15 pb-6 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
              {isAdmin && activeView.id === 'overview' ? 'Cobros mensuales' : activeView.label}
            </h1>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">

            {isAdmin && activeView.id === 'properties' && (
              <button
                className="btn-primary h-12"
                type="button"
                onClick={() => {
                  setEditingDepartment(null);
                  setAssigningTenant(false);
                  setDepartmentError('');
                  setIsDepartmentModalOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Nueva propiedad
              </button>
            )}

            {['overview', 'properties'].includes(activeView.id) && <label className="flex w-full flex-col gap-2 text-sm font-semibold text-taupe sm:w-60">
              Mes de consulta
              <span className="relative">
                <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-taupe" />
                <input
                  className="input login-input"
                  type="month"
                  value={selectedMonth}
                  onChange={(event) => setSelectedMonth(event.target.value)}
                />
              </span>
            </label>}
          </div>
        </header>

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            {error}
          </div>
        )}

        {activeView.id === 'tenants' && (
          <section className="glass-panel p-5 sm:p-6" aria-labelledby="tenant-section-title">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="tenant-section-title" className="text-xl font-semibold">Lista de inquilinos ({tenantProfiles.length})</h2>
              <button
                className="btn-primary"
                type="button"
                aria-expanded={isTenantFormOpen}
                onClick={() => {
                  setTenantNotice('');
                  setIsTenantFormOpen(!isTenantFormOpen);
                }}
              >
                {isTenantFormOpen ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {isTenantFormOpen ? 'Cerrar formulario' : 'Nuevo inquilino'}
              </button>
            </div>
            {tenantNotice && <p className="mt-3 text-sm text-taupe" role="status">{tenantNotice}</p>}
            {isTenantFormOpen && (
              <TenantForm onCreated={(tenant) => {
                setTenantProfiles((current) => [...current.filter(({ id }) => id !== tenant.id), tenant]
                  .sort((first, second) => (first.display_name ?? '').localeCompare(second.display_name ?? '', 'es')));
                setIsTenantFormOpen(false);
                setTenantNotice(`${tenant.display_name} ya tiene cuenta. Usa Asignar en un departamento para vincularlo.`);
              }} />
            )}
            <div className="mt-5 border-t border-graphite/15 pt-5">
              {tenantProfiles.length > 0 && (
                <label className="block max-w-sm text-sm font-semibold">
                  Buscar por nombre
                  <input className="input mt-2" type="search" value={tenantSearch}
                    onChange={(event) => setTenantSearch(event.target.value)} />
                </label>
              )}
              {matchingTenants.length > 0 ? (
                <ul className="mt-4 divide-y divide-graphite/10 rounded-xl border border-graphite/10 bg-white/60 px-4">
                  {matchingTenants.map((tenant) => (
                    <li key={tenant.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                      <span className="font-medium">{tenant.display_name || 'Inquilino'}</span>
                      <span className="text-taupe">
                        {departments.filter(({ tenant_id }) => tenant_id === tenant.id)
                          .map(({ name }) => name).join(', ') || 'Sin departamento asignado'}
                      </span>
                      <button className="btn-secondary" type="button" onClick={() => setEditingTenant(tenant)}>Editar</button>
                      {departments.some(({ tenant_id }) => tenant_id === tenant.id) && (
                        <button className="btn-secondary" type="button" onClick={() => setResetTenant(tenant)}>
                          Restablecer contraseña
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-taupe">
                  {tenantProfiles.length ? 'No hay inquilinos que coincidan con la búsqueda.' : 'Todavía no hay perfiles de inquilinos disponibles.'}
                </p>
              )}
              <button type="button" className="btn-secondary mt-4" onClick={() => setDashboardView('properties')}>
                <Building2 className="h-4 w-4" /> Gestionar asignaciones
              </button>
            </div>
          </section>
        )}

        {activeView.id === 'overview' && <section className={`grid gap-4 sm:grid-cols-2 ${isAdmin ? '2xl:grid-cols-4' : 'lg:grid-cols-3'}`}>
          <SummaryTile icon={WalletCards} label={profile?.role === 'admin' ? 'Total esperado' : 'Renta del mes'} value={formatCurrency(summary.expected)} />
          <SummaryTile icon={Banknote} label={profile?.role === 'admin' ? 'Recaudado' : 'Pago confirmado'} value={formatCurrency(summary.collected)} />
          <SummaryTile
            icon={ReceiptText}
            label={profile?.role === 'admin' ? 'En revisión' : 'Saldo pendiente'}
            value={formatCurrency(profile?.role === 'admin' ? summary.inReview : summary.balance)}
          />
          {isAdmin && <SummaryTile icon={Clock3} label="Saldo por cobrar" value={formatCurrency(Math.max(0, summary.balance))} />}
        </section>}

        {activeView.id === 'review' && <section className="grid gap-3" aria-label="Comprobantes pendientes">
          {reviewRows.length === 0 && <EmptyState icon={ReceiptText} title="No hay pagos en revisión" />}
          {reviewRows.map((record) => (
            <article key={record.id} className="glass-panel flex flex-wrap items-center justify-between gap-4 p-5">
              <div>
                <h2 className="font-semibold">{record.departments?.name || 'Propiedad'}</h2>
                <p className="text-sm text-taupe">{[record.tenant_name, formatMonth(record.rent_month), formatCurrency(record.amount)].filter(Boolean).join(' · ')}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button className="btn-secondary" disabled={!record.voucher_url} onClick={() => setSelectedVoucher(record)}>Ver comprobante</button>
                <button className="btn-primary" onClick={() => {
                  setConfirmationError('');
                  setReturnReason(null);
                  setPaymentToConfirm({ record, departmentName: record.departments?.name });
                }}>Revisar pago</button>
              </div>
            </article>
          ))}
        </section>}

        {activeView.id === 'history' && <HistoryView
          isAdmin={isAdmin}
          payments={historyRows} occupancies={occupancies} filter={historyFilter}
          onFilter={setHistoryFilter} onVoucher={setSelectedVoucher}
        />}

        {['overview', 'properties'].includes(activeView.id) && <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-serif text-3xl capitalize">{formatMonth(selectedMonth)}</h2>
            </div>
            {!isSupabaseConfigured && (
              <p className="rounded-lg border border-graphite/15 bg-white/55 px-3 py-2 text-sm text-taupe">
                Modo demo: conecta Supabase para persistir pagos y archivos.
              </p>
            )}
          </div>

          {activeView.id === 'overview' && <label className="max-w-xs text-sm font-semibold">
            Estado de pago
            <select className="input mt-2" value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value)}>
              <option value="">Todos</option>
              {Object.entries(statusMeta).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>}
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {departments.map((department) => {
              const record = recordsByDepartment[department.id];
              const status = getPaymentStatus(department, record, selectedMonth);
              if (activeView.id === 'overview' && paymentFilter && status !== paymentFilter) return null;

              return (
                <DepartmentCard
                  key={department.id}
                  department={department}
                  record={record}
                  status={status}
                  role={profile?.role}
                  onRegister={() => setSelectedDepartment(department)}
                  onViewVoucher={() => setSelectedVoucher(record)}
                  onConfirm={() => {
                    setConfirmationError('');
                    setReturnReason(null);
                    setPaymentToConfirm({ record, departmentName: department.name });
                  }}
                  onEditDepartment={(assign = false) => {
                    setEditingDepartment(department);
                    setAssigningTenant(assign);
                    setDepartmentError('');
                    setIsDepartmentModalOpen(true);
                  }}
                />
              );
            })}
          </div>

          {activeView.id === 'overview' && paymentFilter && departments.length > 0
            && !departments.some((department) =>
              getPaymentStatus(department, recordsByDepartment[department.id], selectedMonth) === paymentFilter) && (
              <EmptyState icon={ReceiptText} title="No hay pagos con este estado" description="Elige otro estado o mes en los filtros." />
            )}
          {departments.length === 0 && (
            <EmptyState icon={Building2} title={isAdmin ? 'Aún no tienes propiedades registradas' : 'Aún no tienes una propiedad asignada'}
              description={isAdmin ? 'Agrega tu primer departamento desde Propiedades.' : 'Tu departamento aparecerá aquí cuando el dueño lo asigne.'} />
          )}
        </section>}
      </main>

      {isDepartmentModalOpen && (
        <DepartmentModal
          department={editingDepartment}
          assigningTenant={assigningTenant}
          error={departmentError}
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
          error={error}
          role={profile?.role}
          loading={loading}
          onClose={() => setSelectedDepartment(null)}
          onSave={handleSavePayment}
        />
      )}

      {selectedVoucher && (
        <VoucherModal record={selectedVoucher} onClose={() => setSelectedVoucher(null)} />
      )}
      {paymentToConfirm && (
        <ConfirmPaymentDialog
          payment={paymentToConfirm}
          loading={loading}
          error={confirmationError}
          onClose={() => setPaymentToConfirm(null)}
          reason={returnReason}
          onReason={setReturnReason}
          onConfirm={() => handleConfirmPayment(paymentToConfirm.record, returnReason?.trim())}
        />
      )}
      {resetTenant && <ResetPasswordDialog tenant={resetTenant} onClose={() => setResetTenant(null)} />}
      {editingTenant && <EditTenantDialog tenant={editingTenant} onClose={() => setEditingTenant(null)}
        onSaved={(updated) => {
          setTenantProfiles((current) => current.map((item) => item.id === updated.id ? updated : item)
            .sort((first, second) => (first.display_name ?? '').localeCompare(second.display_name ?? '', 'es')));
          setEditingTenant(null);
          setTenantNotice('Nombre del inquilino actualizado.');
        }} />}
      {changePassword && <ResetPasswordDialog onClose={() => setChangePassword(false)} />}
    </div>
  );
}

function TenantForm({ onCreated }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setSaving(true);
    setError('');

    try {
      const { data, error: requestError } = await supabase.functions.invoke('create-tenant', {
        body: Object.fromEntries(fields),
      });
      if (requestError) {
        if (requestError.context?.status === 404) {
          setError('La función create-tenant aún no está publicada en Supabase. Publícala para habilitar el alta de inquilinos.');
          return;
        }
        const details = await requestError.context?.json?.().catch(() => null);
        setError(details?.message || 'No se pudo conectar con la función de creación de inquilinos.');
        return;
      }
      const { data: savedProfile, error: profileError } = await supabase
        .from('profiles').select('id, display_name, role').eq('id', data.id).eq('role', 'tenant').maybeSingle();
      if (profileError || !savedProfile) {
        setError('El alta aún no se completó. Reintenta con la misma cédula y contraseña.');
        return;
      }
      onCreated(savedProfile);
    } catch {
      setError('No se pudo crear el inquilino. Inténtalo de nuevo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="mt-5 border-t border-graphite/15 pt-5" onSubmit={handleSubmit}>
      <p id="tenant-password-help" className="mb-4 text-sm text-taupe">
        El inquilino ingresará con su cédula y una contraseña de al menos 12 caracteres.
      </p>
      <fieldset disabled={saving} className="grid gap-4 md:grid-cols-3">
        <label className="flex flex-col gap-2 text-sm font-semibold">
          Nombre completo
          <input className="input" name="name" maxLength={80} autoComplete="off" required />
        </label>
        <label className="flex flex-col gap-2 text-sm font-semibold">
          Cédula (10 dígitos)
          <input className="input" name="tenantId" type="text" inputMode="numeric"
            pattern="[0-9]{10}" maxLength={10} autoComplete="off" required />
        </label>
        <label className="flex flex-col gap-2 text-sm font-semibold">
          Contraseña inicial
          <input className="input" name="password" type="password" minLength={12} maxLength={72}
            autoComplete="new-password" aria-describedby="tenant-password-help" required />
        </label>
      </fieldset>
      {error && <p className="mt-3 text-sm text-red-800" role="alert">{error}</p>}
      <button className="btn-primary mt-4" type="submit" disabled={saving}>
        {saving ? 'Creando cuenta…' : 'Crear cuenta'}
      </button>
    </form>
  );
}

async function manageOwners(body) {
  const { data, error } = await supabase.functions.invoke('manage-owners', { body });
  if (!error) return data;
  const details = await error.context?.json?.().catch(() => null);
  throw new Error(details?.message || 'No se pudo completar la operación.');
}

function OperatorPanel({ operatorId }) {
  const [owners, setOwners] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [target, setTarget] = useState(null);
  const load = useCallback(async () => {
    try {
      setOwners((await manageOwners({ action: 'list' })).owners);
    } catch (error) {
      setError(error.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function run(body, message) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await manageOwners(body);
      setTarget(null);
      setNotice(message);
      await load();
      return true;
    } catch (error) {
      setError(error.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return <section className="grid gap-5">
    <form className="glass-panel p-5" onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (await run({ action: 'create', ...Object.fromEntries(new FormData(form)) }, 'Cuenta de dueño creada.')) form.reset();
    }}>
      <h2 className="font-serif text-2xl">Nuevo dueño</h2>
      <fieldset disabled={busy} className="grid gap-x-4 md:grid-cols-3">
        <Field label="Nombre"><input className="input" name="name" required maxLength={80} /></Field>
        <Field label="Correo electrónico"><input className="input" name="email" type="email" required maxLength={254} /></Field>
        <Field label="Contraseña inicial"><input className="input" name="password" type="password" autoComplete="new-password" minLength={12} required /></Field>
      </fieldset>
      <button className="btn-primary mt-4" disabled={busy}>Crear dueño</button>
    </form>
    {error && <p className="rounded-xl bg-red-50 p-4 text-red-800" role="alert">{error}</p>}
    {notice && <p className="rounded-xl bg-linen p-4" role="status">{notice}</p>}
    <div className="glass-panel p-5">
      <h2 className="font-serif text-2xl">Dueños registrados</h2>
      {!owners && !error && <p role="status">Cargando cuentas…</p>}
      {owners?.length === 0 && <p>Todavía no hay cuentas.</p>}
      {owners?.map((owner) => <div key={owner.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-graphite/10 py-4">
        <div>
          <p className="font-semibold">{owner.display_name || 'Dueño'}</p>
          <p className="text-sm text-taupe">{owner.suspended ? 'Suspendido' : 'Activo'}{owner.id === operatorId ? ' · Tu cuenta' : ''}</p>
        </div>
        {owner.id !== operatorId && <button className="btn-secondary" disabled={busy} onClick={() => setTarget(owner)}>
          {owner.suspended ? 'Activar acceso' : 'Suspender acceso'}
        </button>}
      </div>)}
      {target && <div className="mt-4 rounded-xl bg-linen/50 p-4">
        <p className="font-semibold">{target.suspended ? 'Activar' : 'Suspender'} el acceso de {target.display_name || 'este dueño'}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-secondary" disabled={busy} onClick={() => setTarget(null)}>Cancelar</button>
          <button className="btn-primary" disabled={busy} onClick={() => run(
            { action: 'access', ownerId: target.id, suspended: !target.suspended },
            target.suspended ? 'Acceso activado.' : 'Acceso suspendido.',
          )}>Confirmar</button>
        </div>
      </div>}
    </div>
  </section>;
}

function BrandMark({ large = false }) {
  return (
    <span className={`brand-mark ${large ? 'h-16 w-16 rounded-2xl' : 'h-11 w-11 rounded-xl'}`} aria-hidden="true">
      <img src="/rentacobro.webp" alt="" />
    </span>
  );
}

function LoginScreen({ operator = false }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleLogin(event) {
    event.preventDefault();
    setLoading(true);
    setError('');

    try {
      const username = identifier.trim();
      const email = tenantIdPattern.test(username) ? await tenantLoginEmail(username) : username;
      if (!email.includes('@')) {
        setError('Ingresa tu cédula de 10 dígitos o tu correo electrónico.');
        return;
      }
      const { error: loginError } = await supabase.auth.signInWithPassword({ email, password });
      if (loginError) {
        setError(loginError.code === 'invalid_credentials'
          ? 'La cédula, el correo o la contraseña son incorrectos.'
          : loginError.message);
      }
    } catch {
      setError('No se pudo iniciar sesión. Inténtalo de nuevo.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page grid min-h-screen bg-[#faf6ee] md:grid-cols-[1.15fr_1fr]">
      <section className="login-brand relative isolate flex flex-col overflow-hidden bg-graphite px-6 pb-8 pt-6 text-linen sm:px-10 md:pb-16 md:pt-10 lg:px-16 xl:px-24">
        <div className="flex items-center gap-3 text-xl font-semibold tracking-tight">
          <BrandMark />
          RentaCobro
        </div>
        <div className="relative mt-10 max-w-xl md:my-auto md:py-16">
          <p className="font-serif text-4xl leading-[1.03] tracking-tight sm:text-5xl xl:text-7xl">Gestiona tus<br /> arriendos</p>
          <p className="mt-4 max-w-xs text-sm leading-6 text-khaki md:mt-6 md:text-base">
            Consulta tus pagos mensuales y comprobantes en un solo lugar.
          </p>
        </div>
      </section>

      <section className="flex items-center justify-center px-6 py-10 sm:px-10 md:py-16" aria-labelledby="login-title">
        <form className="w-full max-w-sm" onSubmit={handleLogin}>
          <h1 id="login-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">{operator ? 'Acceso de operador' : 'Iniciar sesión'}</h1>
          <p className="mt-2 text-sm leading-6 text-taupe">
            Accede con tu cédula o correo electrónico y tu contraseña.
          </p>

          <label htmlFor="login-identifier" className="mt-8 block text-sm font-semibold">Cédula o correo electrónico</label>
          <div className="relative mt-2">
            <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-taupe" aria-hidden="true" />
            <input
              id="login-identifier"
              className="input login-input"
              type="text"
              autoCapitalize="none"
              spellCheck={false}
              autoComplete="username"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              required
            />
          </div>

          <label htmlFor="login-password" className="mt-5 block text-sm font-semibold">Contraseña</label>
          <div className="relative mt-2">
            <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-taupe" aria-hidden="true" />
            <input
              id="login-password"
              className="input login-input login-input-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <button
              className="focus-ring absolute right-1 top-0.5 grid h-11 w-11 place-items-center rounded-lg text-taupe hover:bg-linen/50"
              type="button"
              aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              aria-controls="login-password"
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
            </button>
          </div>

          {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}

          <button className="btn-primary mt-6 h-12 w-full rounded-xl" type="submit" disabled={loading}>
            {loading ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Ingresando…</> :
              <>Entrar <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
          </button>
        </form>
      </section>
    </main>
  );
}

function MissingProfileScreen({ loadFailed, onSignOut }) {
  return (
    <main className="app-shell flex items-center justify-center px-4">
      <section className="glass-panel w-full max-w-lg border-t-4 border-t-taupe p-6 sm:p-8">
        <div className="icon-box mb-5 h-12 w-12">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <p className="section-title mb-2">Perfil pendiente</p>
        <h1 className="font-serif text-4xl leading-tight">{loadFailed ? 'No se pudo cargar tu perfil' : 'Falta asignar un rol'}</h1>
        <p className="mt-3 text-sm leading-6 text-taupe">
          {loadFailed
            ? 'Recarga la página para volver a consultar tu perfil.'
            : 'Tu sesión está activa. Pide al administrador que revise el perfil vinculado a tu cuenta.'}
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

function EmptyState({ icon: Icon, title, description }) {
  return (
    <div className="grid justify-items-center rounded-2xl border border-dashed border-taupe/35 bg-white/35 px-5 py-10 text-center">
      <span className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-linen text-graphite">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <p className="font-semibold">{title}</p>
      {description && <p className="mt-1 text-sm text-taupe">{description}</p>}
    </div>
  );
}

function SummaryTile({ icon: Icon, label, value }) {
  return (
    <article className="glass-panel flex items-start gap-4 p-5">
      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-linen text-graphite">
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-taupe">{label}</p>
        <p className="mt-1 break-words text-2xl font-semibold tabular-nums tracking-tight text-graphite sm:text-3xl">{value}</p>
      </div>
    </article>
  );
}

function DepartmentCard({ department, record, status, role, onRegister, onViewVoucher, onConfirm, onEditDepartment }) {
  const meta = statusMeta[status];
  const StatusIcon = meta.icon;
  const canConfirm = role === 'admin' && record?.status === 'submitted';
  const isVacant = status === 'vacant';
  const canRegisterPayment = role === 'admin' && !isVacant && !record;
  const tenantPaymentIsConfirmed = role === 'tenant' && (record?.status === 'paid' || (!record?.status && record));
  const primaryLabel = role === 'tenant'
    ? tenantPaymentIsConfirmed ? 'Pago confirmado' : record ? 'Actualizar comprobante' : 'Enviar comprobante'
    : 'Registrar pago manual';

  return (
    <article className="glass-panel flex flex-col overflow-hidden">
      <div className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-taupe">{isVacant ? 'Sin arrendatario' : department.tenant_name || (department.tenant_id ? 'Inquilino asignado' : 'Sin arrendatario actual')}</p>
          <h3 className="mt-1 text-2xl font-semibold leading-tight text-graphite">{department.name}</h3>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold ${meta.panel} ${meta.text}`}>
          <StatusIcon className="h-4 w-4" />
          {meta.label}
        </span>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 text-sm">
        <Info label="Renta" value={formatCurrency(department.expected_amount)} />
        <Info label="Día de corte" value={`${department.due_day}`} />
        {!isVacant && <>
          <Info label={record?.status === 'submitted' ? 'Reportado' : 'Cobrado'} value={formatCurrency(record?.amount)} />
          <Info label={record?.status === 'submitted' ? 'Fecha de reporte' : 'Fecha registrada'} value={record?.paid_at || '—'} />
        </>}
      </div>

      {record?.bank_reference && (
        <p className="mt-4 rounded-lg border border-white/50 bg-white/55 px-3 py-2 text-sm font-medium text-taupe">
          Ref. {record.bank_reference}
        </p>
      )}
      {paymentMethods[record?.payment_method] && (
        <p className="mt-3 text-sm font-medium text-taupe">Método · {paymentMethods[record.payment_method]}</p>
      )}
      {record?.status === 'rejected' && (
        <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{record.rejection_reason || 'Se requiere un comprobante nuevo.'}</p>
      )}

      </div>
      <div className="mt-auto flex flex-wrap gap-2 border-t border-graphite/10 px-5 py-4">
        {role === 'admin' && (
          <button
            className="btn-secondary"
            type="button"
            onClick={() => onEditDepartment(true)}
          >
            <Settings2 className="h-4 w-4" />
            Asignar
          </button>
        )}
        {role === 'admin' && (
          <button className="btn-secondary" type="button" onClick={() => onEditDepartment()}>
            Editar propiedad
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
        {!isVacant && <button
          className="btn-secondary"
          type="button"
          onClick={onViewVoucher}
          disabled={!record?.voucher_url}
        >
          <Eye className="h-4 w-4" />
          Comprobante
        </button>}
      </div>
    </article>
  );
}

function Info({ label, value }) {
  return (
    <div className="min-w-0 break-words rounded-xl bg-linen/35 px-3 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-taupe">{label}</p>
      <p className="mt-1 font-semibold text-graphite">{value}</p>
    </div>
  );
}

function DepartmentModal({ department, assigningTenant, error, loading, tenants, onClose, onSave }) {
  const [name, setName] = useState(department?.name || '');
  const [tenantId, setTenantId] = useState(department?.tenant_id || '');
  const [expectedAmount, setExpectedAmount] = useState(department?.expected_amount || '');
  const [dueDay, setDueDay] = useState(department?.due_day || '5');
  const isEditing = Boolean(department);

  function handleSubmit(event) {
    event.preventDefault();
    onSave({
      id: department?.id,
      name: cleanText(name, 80),
      tenant_id: tenantId,
      expected_amount: expectedAmount,
      due_day: dueDay,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-graphite/45 p-3 backdrop-blur-sm sm:items-center sm:justify-center">
      <form className="dialog-panel max-w-lg p-5 sm:p-7" onSubmit={handleSubmit}>
        {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="section-title">Admin</p>
            <h2 className="mt-1 text-2xl font-semibold text-graphite">
              {assigningTenant ? 'Asignar inquilino' : isEditing ? 'Editar propiedad' : 'Nueva propiedad'}
            </h2>
            {assigningTenant && <p className="mt-1 text-sm text-taupe">{department.name}</p>}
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

        {!assigningTenant && <>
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

        </>}
        {assigningTenant && <Field label="Inquilino asignado">
          <select
            className="input"
            value={tenantId}
            onChange={(event) => setTenantId(event.target.value)}
          >
            <option value="">Sin asignar</option>
            {tenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>
                {tenant.display_name || tenant.id}
              </option>
            ))}
          </select>
        </Field>}
        {assigningTenant && tenants.length === 0 && (
          <p className="mt-3 text-sm text-taupe">Crea primero una cuenta desde Inquilinos → Nuevo inquilino.</p>
        )}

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
            {assigningTenant ? 'Guardar asignación' : isEditing ? 'Guardar cambios' : 'Guardar propiedad'}
          </button>
        </div>
      </form>
    </div>
  );
}

function PaymentModal({ department, month, existingRecord, error, role, loading, onClose, onSave }) {
  const [amount, setAmount] = useState(existingRecord?.amount || department.expected_amount || '');
  const [paidAt, setPaidAt] = useState(existingRecord?.paid_at || new Date().toISOString().slice(0, 10));
  const [bankReference, setBankReference] = useState(existingRecord?.bank_reference || '');
  const [notes, setNotes] = useState(existingRecord?.notes || '');
  const [file, setFile] = useState(null);
  const [method, setMethod] = useState('');
  const isTenant = role === 'tenant';

  function handleSubmit(event) {
    event.preventDefault();
    onSave({
      department_id: department.id,
      amount,
      paid_at: paidAt,
      payment_method: method,
      bank_reference: isTenant ? cleanOptionalText(bankReference, 120) : null,
      notes: isTenant ? cleanOptionalText(notes, 500) : null,
      file: isTenant ? file : null,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-graphite/45 p-3 backdrop-blur-sm sm:items-center sm:justify-center">
      <form className="dialog-panel max-w-lg p-5 sm:p-7" onSubmit={handleSubmit}>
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

        {!isTenant && (
          <Field label="Método de pago">
            <select className="input" value={method} required onChange={(event) => setMethod(event.target.value)}>
              <option value="">Selecciona un método</option>
              <option value="cash">{paymentMethods.cash}</option>
              <option value="deposit">{paymentMethods.deposit}</option>
            </select>
          </Field>
        )}

        {isTenant ? (
          <div className="rounded-xl bg-linen/35 p-4">
            <p className="font-semibold">Renta del mes · {formatCurrency(existingRecord?.amount ?? department.expected_amount)}</p>
            <p className="mt-1 text-sm text-taupe">La fecha de reporte se registra automáticamente. El dueño confirmará el pago después de verificar la transferencia.</p>
          </div>
        ) : <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Monto cobrado">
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
        </div>}

        {isTenant && <Field label="Referencia bancaria (opcional)">
          <input
            className="input"
            placeholder="Numero de transaccion"
            type="text"
            value={bankReference}
            onChange={(event) => setBankReference(event.target.value)}
          />
        </Field>}

        {isTenant && <Field label="Notas">
          <textarea
            className="input min-h-24 resize-none py-3"
            placeholder="Banco, titular, observaciones..."
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </Field>}

        {isTenant && <Field label="Comprobante de transferencia">
          <input
            className="input file:mr-3 file:rounded-lg file:border-0 file:bg-graphite file:px-3 file:py-2 file:text-sm file:font-semibold file:text-linen"
            accept="image/png,image/jpeg,application/pdf"
            type="file"
            required={!existingRecord?.voucher_path || existingRecord.status === 'rejected'}
            onChange={(event) => setFile(event.target.files?.[0] || null)}
          />
        </Field>}

        {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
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

function HistoryView({ isAdmin, payments, occupancies, filter, onFilter, onVoucher }) {
  const matches = (...values) => values.join(' ').toLocaleLowerCase('es').includes(filter.toLocaleLowerCase('es').trim());
  const paymentRows = payments.filter((row) => matches(row.departments?.name, row.department_name, row.tenant_name, row.rent_month));
  const assignmentRows = occupancies.filter((row) => matches(row.departments?.name, row.department_name, row.tenant_name));

  return (
    <section className="grid gap-5">
      <label className="max-w-sm text-sm font-semibold">
        {isAdmin ? 'Buscar por propiedad, inquilino o mes' : 'Buscar por propiedad o mes'}
        <input className="input mt-2" type="search" value={filter} onChange={(event) => onFilter(event.target.value)} />
      </label>
      <div className="glass-panel p-5">
        <h2 className="text-xl font-semibold">{isAdmin ? 'Pagos registrados' : 'Mis pagos y comprobantes'}</h2>
        {paymentRows.length === 0 && <div className="mt-4"><EmptyState icon={ReceiptText} title="No hay pagos para mostrar" /></div>}
        {paymentRows.map((row) => (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-graphite/10 py-3" key={row.id}>
            <div>
              <p className="font-semibold">{row.department_name || row.departments?.name || 'Propiedad'}</p>
              <p className="text-sm text-taupe">{[row.tenant_name, formatMonth(row.rent_month), formatCurrency(row.amount), statusMeta[row.status || 'paid']?.label].filter(Boolean).join(' · ')}</p>
              {row.rejection_reason && <p className="text-sm text-red-800">{row.rejection_reason}</p>}
            </div>
            {row.voucher_url && <button className="btn-secondary" onClick={() => onVoucher(row)}>Ver comprobante</button>}
          </div>
        ))}
      </div>
      {isAdmin && <div className="glass-panel p-5">
        <h2 className="text-xl font-semibold">Períodos de ocupación</h2>
        {assignmentRows.length === 0 && <div className="mt-4"><EmptyState icon={Building2} title="No hay asignaciones para mostrar" /></div>}
        {assignmentRows.map((row) => (
          <div className="border-b border-graphite/10 py-3" key={row.id}>
            <p className="font-semibold">{row.department_name || row.departments?.name || 'Propiedad'} · {row.tenant_name || 'Inquilino'}</p>
            <p className="text-sm text-taupe">
              {new Date(row.started_at).toLocaleDateString('es-EC')} — {row.ended_at ? new Date(row.ended_at).toLocaleDateString('es-EC') : 'Actual'}
            </p>
          </div>
        ))}
      </div>}
    </section>
  );
}

function EditTenantDialog({ tenant, onClose, onSaved }) {
  const dialogRef = useRef(null);
  const [storedTenantId, setStoredTenantId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    supabase.functions.invoke('create-tenant', { body: { action: 'details', id: tenant.id } })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setError('No se pudo consultar la cédula. Cierra la ficha y vuelve a abrirla.');
        else setStoredTenantId(data.tenantId);
      });
    return () => { active = false; };
  }, [tenant.id]);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  async function save(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = fields.get('name').trim();
    const tenantId = fields.get('tenantId').trim();
    setSaving(true);
    setError('');
    try {
      const { data, error: saveError } = await supabase.functions.invoke('create-tenant', {
        body: { action: 'rename', id: tenant.id, name, tenantId: tenantId === storedTenantId ? '' : tenantId },
      });
      if (saveError) {
        const details = await saveError.context?.json?.().catch(() => null);
        setError(details?.message || 'No se pudo actualizar el inquilino.');
      } else onSaved(data);
    } catch {
      setError('No se pudo actualizar el inquilino.');
    } finally {
      setSaving(false);
    }
  }

  return <dialog ref={dialogRef} className="dialog-panel p-6 backdrop:bg-graphite/55"
    aria-labelledby="edit-tenant-title" onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
    <form onSubmit={save}>
      <h2 id="edit-tenant-title" className="font-serif text-2xl">Editar inquilino</h2>
      <Field label="Nombre completo">
        <input className="input" name="name" defaultValue={tenant.display_name ?? ''} maxLength={80} required disabled={saving} />
      </Field>
      {storedTenantId === null ? <p className="mt-3 text-sm">Consultando la cédula…</p> : (
        <Field label="Cédula de acceso">
          <input className="input" name="tenantId" type="text" inputMode="numeric" pattern="[0-9]{10}"
            maxLength={10} autoComplete="off" defaultValue={storedTenantId} required={Boolean(storedTenantId)} disabled={saving} />
          {!storedTenantId && <span className="font-normal">Esta cuenta es anterior al registro de cédulas en la ficha. Puedes ingresar la cédula correcta o dejar el campo vacío.</span>}
        </Field>
      )}
      {error && <p className="mt-3 text-sm text-red-800" role="alert">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn-secondary" type="button" disabled={saving} onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={saving || storedTenantId === null}>{saving ? 'Guardando…' : 'Guardar cambios'}</button>
      </div>
    </form>
  </dialog>;
}

function ResetPasswordDialog({ tenant, onClose }) {
  const dialogRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [generated, setGenerated] = useState('');
  const [changed, setChanged] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setLoading(true);
    setError('');
    try {
      if (tenant) {
        const { data, error: resetError } = await supabase.functions.invoke('reset-tenant-password', { body: { tenantId: tenant.id } });
        if (resetError) {
          const details = await resetError.context?.json?.().catch(() => null);
          setError(details?.message || 'No se pudo restablecer la contraseña.');
        } else setGenerated(data.password);
      } else {
        const { error: changeError } = await supabase.auth.updateUser({
          password: fields.get('password'), currentPassword: fields.get('currentPassword'),
        });
        if (changeError) setError('No se pudo cambiar la contraseña. Revisa la contraseña actual y vuelve a intentarlo.');
        else setChanged(true);
      }
    } catch {
      setError('No se pudo completar la operación.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <dialog ref={dialogRef} className="dialog-panel max-w-md p-6 backdrop:bg-graphite/55"
      aria-labelledby="password-dialog-title" onCancel={(event) => { event.preventDefault(); if (!loading) onClose(); }}>
      <form onSubmit={submit}>
        <h2 className="font-serif text-2xl" id="password-dialog-title">{tenant ? 'Restablecer contraseña' : 'Cambiar contraseña'}</h2>
        {tenant && !generated && <p className="mt-3 text-sm">Genera una contraseña para {tenant.display_name || 'este inquilino'}. La contraseña actual dejará de funcionar.</p>}
        {generated && <Field label="Contraseña generada">
          <input className="input" value={generated} readOnly onFocus={(event) => event.currentTarget.select()} />
          <span>Compártela en privado y pídele al inquilino que la cambie al entrar.</span>
        </Field>}
        {!tenant && !changed && <>
          <Field label="Contraseña actual"><input className="input" name="currentPassword" type="password" autoComplete="current-password" required /></Field>
          <Field label="Nueva contraseña"><input className="input" name="password" type="password" autoComplete="new-password" minLength={12} required /></Field>
        </>}
        {changed && <p className="mt-3" role="status">Contraseña actualizada.</p>}
        {error && <p className="mt-3 text-sm text-red-800" role="alert">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-secondary" type="button" disabled={loading} onClick={onClose}>{generated || changed ? 'Cerrar' : 'Cancelar'}</button>
          {!generated && !changed && <button className="btn-primary" disabled={loading}>{loading ? 'Guardando…' : tenant ? 'Generar contraseña' : 'Guardar contraseña'}</button>}
        </div>
      </form>
    </dialog>
  );
}

function ConfirmPaymentDialog({ payment, loading, error, reason, onReason, onClose, onConfirm }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="dialog-panel w-[calc(100%-2rem)] max-w-md p-5 backdrop:bg-graphite/55 backdrop:backdrop-blur-sm sm:p-7"
      aria-labelledby="confirm-payment-title"
      aria-describedby="confirm-payment-description"
      onCancel={(event) => {
        event.preventDefault();
        if (!loading) onClose();
      }}
    >
      <div className="icon-box mb-4"><CheckCircle2 className="h-5 w-5" aria-hidden="true" /></div>
      <h2 id="confirm-payment-title" className="font-serif text-3xl">Confirmar pago</h2>
      <p id="confirm-payment-description" className="mt-2 text-sm leading-6 text-taupe">
        Comprueba que la transferencia llegó a tu cuenta bancaria antes de marcar este mes como pagado.
      </p>
      <div className="mt-4 rounded-xl bg-linen/45 p-4">
        <p className="font-semibold">{payment.departmentName}</p>
        <p className="text-sm text-taupe">{formatMonth(payment.record.rent_month)}</p>
        <p className="mt-2 text-xl font-semibold">{formatCurrency(payment.record.amount)}</p>
      </div>
      {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
      {reason !== null && <Field label="Motivo de devolución">
        <textarea className="input min-h-24 py-2" maxLength={300} value={reason} onChange={(event) => onReason(event.target.value)} />
      </Field>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button className="btn-secondary" type="button" autoFocus disabled={loading} onClick={onClose}>Cancelar</button>
        {reason === null && <button className="btn-secondary" type="button" disabled={loading} onClick={() => onReason('')}>Devolver comprobante</button>}
        <button className="btn-primary" type="button" disabled={loading || (reason !== null && !reason.trim())} onClick={onConfirm}>
          {loading ? 'Guardando…' : reason === null ? 'Marcar como pagado' : 'Enviar motivo'}
        </button>
      </div>
    </dialog>
  );
}

function VoucherModal({ record, onClose }) {
  const isPdf = record.voucher_url?.toLowerCase().includes('.pdf');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-graphite/45 p-3 backdrop-blur-sm">
      <div className="dialog-panel max-w-3xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-graphite/10 bg-[#faf6ee] p-4 sm:px-6">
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
