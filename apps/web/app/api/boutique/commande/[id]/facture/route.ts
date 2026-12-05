import {orderDocument} from "../documents";

type Ctx = {params: Promise<{id: string}>};

/** The invoice of an order, for its buyer (the order's secret in the address). */
export async function GET(req: Request, {params}: Ctx) {
    return orderDocument(req, (await params).id, "invoice");
}
