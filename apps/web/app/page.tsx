import {auth} from "@/lib/auth";
import {headers} from "next/headers";
import {PublicHeader} from "@/components/landing/header";
import {Hero} from "@/components/landing/hero";
import {PressSection} from "@/components/landing/press";
import {AboutSection} from "@/components/landing/about";
import {Partners} from "@/components/landing/partners";
import {DiscordSection} from "@/components/landing/discord";
import {OrganizationTree} from "@/components/landing/organization";
import {PublicFooter} from "@/components/landing/footer";
import {ScrollReveal} from "@/components/landing/scroll-reveal";
import {ShopSection} from "@/components/landing/shop";
import {getPublicProducts, getShopConfig} from "@/lib/shopServer";

import {constructMetadata} from "@/lib/metadata";
import prisma from "@/lib/prisma";

export const metadata = constructMetadata({
    title: "Le Trèfle 2.0 - Services d'écoute et de soutien moral",
    description: "Soutien moral et écoute anonyme par l'association Le Trèfle 2.0. Échangez gratuitement et en toute sécurité avec nos écoutants.",
});

export default async function Home() {
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    // The shop shows here only once it is open and has something to sell
    const shopProducts = await getShopConfig()
        .then(config => config.enabled ? getPublicProducts(3) : [])
        .catch(e => {
            // The home page never fails because of the shop
            console.error("[shop] home page section unavailable:", e instanceof Error ? e.message : e);
            return [];
        });

    // Only what the page shows: this goes to every visitor (never the Discord ids nor the sync state)
    const rawCategories = await prisma.teamCategory.findMany({
        select: {
            id: true, name: true, icon: true, type: true, color: true, order: true,
            members: {
                select: {
                    id: true, role: true, isLead: true, teamName: true,
                    person: {select: {name: true, image: true, bio: true}},
                },
                orderBy: {
                    person: {
                        name: 'asc'
                    }
                }
            }
        },
        orderBy: { order: 'asc' }
    });

    // Les membres sans personne associée (personId nullable) ne sont pas affichables
    const categories = rawCategories.map(category => ({
        ...category,
        members: category.members.filter(
            (member): member is typeof member & { person: NonNullable<typeof member.person> } => member.person !== null
        ),
    }));

    // Onboarding: ne pas rediriger d'ici, laisser la page d'accueil publique
    // La redirection se fera dans la page d'authentification si nécessaire

    return (
        <div className="flex min-h-screen flex-col">
            <PublicHeader session={session}/>
            {/* One background for the whole page: the sections paint none, only soft patches of colour (Bubble) over
                a fine grain that keeps the gradients from showing steps */}
            <main className="relative isolate flex-1 overflow-x-clip">
                <div aria-hidden className="home-grain pointer-events-none absolute inset-0 -z-[5]"/>
                <Hero/>
                <ScrollReveal animation="fade-in">
                    <PressSection/>
                </ScrollReveal>
                <ScrollReveal>
                    <AboutSection/>
                </ScrollReveal>
                {shopProducts.length > 0 && (
                    <ScrollReveal>
                        <ShopSection products={shopProducts}/>
                    </ScrollReveal>
                )}
                <ScrollReveal>
                    <DiscordSection/>
                </ScrollReveal>
                <ScrollReveal>
                    <Partners/>
                </ScrollReveal>
                <ScrollReveal>
                    <OrganizationTree categories={categories}/>
                </ScrollReveal>
            </main>
            <ScrollReveal animation="fade-in">
                <PublicFooter/>
            </ScrollReveal>
        </div>
    );
}