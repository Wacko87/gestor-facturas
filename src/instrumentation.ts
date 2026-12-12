export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { installVeriFactuLifecycleHooks } = await import('@/lib/invoice-lifecycle');
    const { runStartupMaintenance } = await import('@/lib/db/maintenance');
    installVeriFactuLifecycleHooks();
    runStartupMaintenance();
  }
}
