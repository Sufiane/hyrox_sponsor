<script lang="ts">
  import { createPaymentRecoveryApi } from '../../../lib/pay/payment-recovery-api.ts';
  import PaymentRecoveryPanel from '../../../lib/pay/PaymentRecoveryPanel.svelte';
  import { createPaymentConfirmLoader } from '../../../lib/pay/stripe-confirm.ts';

  let { data } = $props();

  const api = createPaymentRecoveryApi(import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000', fetch);
  const confirmLoader = createPaymentConfirmLoader(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY);
</script>

<svelte:head>
  <title>Confirm your payment | Hyrox Sponsor</title>
  <meta name="robots" content="noindex, nofollow, noarchive" />
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<div class="mx-auto w-full max-w-md p-4 sm:py-8">
  {#key data.token}
    <PaymentRecoveryPanel token={data.token} {api} {confirmLoader} />
  {/key}
</div>
