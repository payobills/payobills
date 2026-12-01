import { gql, type Client } from "@urql/svelte";
import type { BillDTO } from "$lib/types";

export type UploadBillStatementInput = {
	bill: BillDTO;
	billStatementFile: File;
	billPeriodDetails: { billStartDate: Date; billEndDate: Date };
};

const toIsoDate = (date: Date) =>
	Intl.DateTimeFormat("en-CA", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(date.getTime());

/** Uploads the statement file, then links it to the bill as a new bill statement. */
export const uploadBillStatement = async (
	client: Client,
	{ bill, billStatementFile, billPeriodDetails }: UploadBillStatementInput,
) => {
	const formdata = new FormData();
	formdata.append(
		"tags",
		JSON.stringify({
			CorrelationID: bill.id,
			Type: "BILL_STATEMENT",
			Note: billStatementFile.name,
		}),
	);
	formdata.append("file", billStatementFile, billStatementFile.name);

	const response = await fetch("/files/files", {
		method: "POST",
		body: formdata,
	});
	if (!response.ok) {
		throw new Error(`File upload failed: ${response.statusText}`);
	}

	const fileUploadResult = (await response.json()) as { data: { id: string } };

	const { error } = await client
		.mutation(
			gql`
				mutation (
					$fileId: Int!
					$billId: Int!
					$billPeriodStartDate: String!
					$billPeriodEndDate: String!
				) {
					addBillStatement(
						dto: {
							notes: ""
							startDate: $billPeriodStartDate
							endDate: $billPeriodEndDate
							file: { id: $fileId }
							bill: { id: $billId }
						}
					) {
						id
						startDate
						endDate
						notes
						bill {
							id
							name
						}
					}
				}
			`,
			{
				billId: +bill.id,
				fileId: +fileUploadResult.data.id,
				billPeriodStartDate: toIsoDate(billPeriodDetails.billStartDate),
				billPeriodEndDate: toIsoDate(billPeriodDetails.billEndDate),
			},
		)
		.toPromise();

	if (error) throw error;
};
