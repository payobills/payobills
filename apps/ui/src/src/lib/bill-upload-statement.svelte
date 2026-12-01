<script lang="ts">
import type { BillDTO } from "$lib/types";

export let bill: BillDTO;
export let onBillStatementFormUpload: any;
/** A file handed in from elsewhere (e.g. the share target); hides the file picker. */
export let file: File | undefined = undefined;

let rightNow = new Date();
let billPeriod: string = `${rightNow.getFullYear()}-${rightNow.getMonth() + 1}`;
$: billPeriodDetails = {
  billStartDate: bill.billingDate
    ? new Date(
        +billPeriod.split("-")[0],
        +billPeriod.split("-")[1] - 2,
        bill.billingDate + 1,
      )
    : new Date("invalid"),
  billEndDate: bill.billingDate
    ? new Date(
        +billPeriod.split("-")[0],
        +billPeriod.split("-")[1] - 1,
        bill.billingDate,
      )
    : new Date("invalid"),
};

let selectedFiles: FileList | undefined;
$: billStatementFile = file ?? selectedFiles?.[0];
</script>

<form
  on:submit|preventDefault={() =>
    onBillStatementFormUpload({ bill, billStatementFile, billPeriodDetails })}
>
  <label for="billPeriod"
    >Bill Period:
    <input id="billPeriod" type="month" bind:value={billPeriod} />
  </label>

  {JSON.stringify(billPeriod)}
  
  <p>startdate: {Number.isNaN(billPeriodDetails.billStartDate.getTime())?'we cooked':billPeriodDetails.billStartDate}</p>
  <p>enddate: {Number.isNaN(billPeriodDetails.billEndDate.getTime())?'we cooked':billPeriodDetails.billEndDate}</p>

  <br>

  {#if !file}
    <label
      >Choose file:
      <input type="file" bind:files={selectedFiles} /></label
    >
  {/if}
  {#if billStatementFile}
    Selected file: {billStatementFile.name}
  {:else}
    No file chosen
  {/if}

  <button type="submit" disabled={!billStatementFile}>Submit</button>
</form>
