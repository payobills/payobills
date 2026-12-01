<script lang="ts">
import { onMount } from "svelte";
import { goto } from "$app/navigation";
import { queryStore, gql } from "@urql/svelte";
import { billsUrql } from "$lib/stores/urql";
import { nav } from "$lib/stores/nav";
import { toasts } from "$lib/stores/ui-toast";
import BillUploadStatement from "$lib/bill-upload-statement.svelte";
import type { BillDTO } from "$lib/types";
import { CONSTANTS } from "../../../constants";
import {
  uploadBillStatement,
  type UploadBillStatementInput,
} from "$utils/upload-bill-statement";

// The service worker stashes the shared PDF in a cache (see service-worker.ts).
let sharedFile: File | undefined;
let loadingSharedFile = true;
let selectedBillId = "";

const billsQuery = queryStore({
  client: $billsUrql,
  query: gql`
    query {
      bills {
        id
        name
        billingDate
        payByDate
        isEnabled
      }
    }
  `,
});

$: bills = (($billsQuery.data?.bills ?? []) as BillDTO[]).filter(
  (bill) => bill.isEnabled !== false,
);
$: selectedBill = bills.find((bill) => bill.id === selectedBillId);

const clearSharedFile = async () => {
  const cache = await caches.open(CONSTANTS.SHARE_TARGET_CACHE);
  await cache.delete(CONSTANTS.SHARED_STATEMENT_KEY);
};

onMount(async () => {
  nav.update((prev) => ({ ...prev, isOpen: true }));
  try {
    const cache = await caches.open(CONSTANTS.SHARE_TARGET_CACHE);
    const response = await cache.match(CONSTANTS.SHARED_STATEMENT_KEY);
    if (response) {
      const blob = await response.blob();
      const name = decodeURIComponent(
        response.headers.get("x-file-name") ?? "statement.pdf",
      );
      sharedFile = new File([blob], name, {
        type: blob.type || "application/pdf",
      });
    }
  } catch (err) {
    console.error("Unable to read shared statement", err);
  } finally {
    loadingSharedFile = false;
  }
});

const onBillStatementFormUpload = async (inputs: UploadBillStatementInput) => {
  try {
    await uploadBillStatement($billsUrql, inputs);
    await clearSharedFile();
    toasts.show(`Statement added to ${inputs.bill.name}`, "success");
    goto(`/bills?id=${inputs.bill.id}`);
  } catch (error) {
    console.error("Error:", error);
    toasts.show("Unable to add the statement, please try again", "error");
  }
};

const discard = async () => {
  await clearSharedFile();
  goto("/");
};
</script>

<section>
  <h1>Add bill statement</h1>

  {#if loadingSharedFile}
    <p>Loading shared file...</p>
  {:else if !sharedFile}
    <p>
      No shared statement found. Share a PDF to payobills from another app, or
      upload one from a bill's page.
    </p>
  {:else}
    <p class="file-name">{sharedFile.name}</p>

    {#if $billsQuery.fetching}
      <p>Loading bills...</p>
    {:else if $billsQuery.error}
      <p>🙆‍♂️ Uh oh! Unable to fetch your bills!</p>
    {:else if bills.length === 0}
      <p>You don't have any bills yet. <a href="/bills/add">Add a bill</a> first.</p>
    {:else}
      <label for="bill">
        Bill:
        <select id="bill" bind:value={selectedBillId}>
          <option value="" disabled>Choose a bill</option>
          {#each bills as bill (bill.id)}
            <option value={bill.id}>{bill.name}</option>
          {/each}
        </select>
      </label>

      {#if selectedBill}
        {#key selectedBill.id}
          <BillUploadStatement
            bill={selectedBill}
            file={sharedFile}
            {onBillStatementFormUpload}
          />
        {/key}
      {/if}
    {/if}

    <div class="actions">
      <button on:click={discard}>Discard</button>
    </div>
  {/if}
</section>

<style>
  section {
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  h1 {
    font-size: 1.2rem;
    font-weight: 600;
  }

  p {
    font-size: 0.8rem;
  }

  .file-name {
    font-family: "JetBrains Mono", monospace;
    word-break: break-all;
  }

  .actions > button {
    width: 100%;
  }
</style>
