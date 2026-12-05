"use client";

import {useState} from "react";
import Link from "next/link";
import {ExternalLink, Settings} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs";
import {Badge} from "@/components/ui/badge";
import type {ShopConfig} from "@/lib/shop";
import type {AdminOrder, AdminProduct} from "@/app/actions/shopAdmin";
import {OrdersTab} from "./orders-tab";
import {ProductsTab} from "./products-tab";

export function ShopAdmin({initial}: {
    initial: {products: AdminProduct[]; orders: AdminOrder[]; config: ShopConfig};
}) {
    const [products, setProducts] = useState(initial.products);
    const [orders, setOrders] = useState(initial.orders);
    const config = initial.config;
    const toHandle = orders.filter(o => o.status === "PAID").length;

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3 text-sm">
                <Badge variant={config.enabled ? "default" : "secondary"}>
                    {config.enabled ? "Boutique ouverte" : "Boutique fermée"}
                </Badge>
                <Link href="/boutique" target="_blank" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                    Voir la boutique <ExternalLink className="size-3.5"/>
                </Link>
                {/* Its settings are in the configuration, with the others (same permission) */}
                <Button asChild size="sm" variant="outline" className="ml-auto">
                    <Link href="/app/admin/settings/boutique">
                        <Settings className="mr-2 size-4"/> Réglages et codes promo
                    </Link>
                </Button>
            </div>
            <Tabs defaultValue="orders">
                <TabsList>
                    <TabsTrigger value="orders">
                        Commandes{toHandle > 0 && <Badge className="ml-2 h-5 px-1.5">{toHandle}</Badge>}
                    </TabsTrigger>
                    <TabsTrigger value="products">Articles</TabsTrigger>
                </TabsList>
                <TabsContent value="orders" className="mt-4">
                    <OrdersTab orders={orders} setOrders={setOrders}/>
                </TabsContent>
                <TabsContent value="products" className="mt-4">
                    <ProductsTab products={products} setProducts={setProducts}/>
                </TabsContent>
            </Tabs>
        </div>
    );
}
