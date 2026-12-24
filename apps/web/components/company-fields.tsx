"use client";

import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {cn} from "@/lib/utils";
import {type CompanyInput, isFrance, LEGAL_FORMS} from "@/lib/company";

/** The company an invoice or a tax receipt is made out to: name, legal form, SIREN or SIRET, address. */
export function CompanyFields({value, onChange, idPrefix = "company"}: {
    value: CompanyInput;
    onChange: (value: CompanyInput) => void;
    idPrefix?: string;
}) {
    const field = (key: keyof CompanyInput, label: string, props: React.ComponentProps<"input"> = {}, className = "") => (
        <div className={cn("flex flex-col gap-1.5", className)}>
            <Label htmlFor={`${idPrefix}-${key}`}>{label}</Label>
            <Input id={`${idPrefix}-${key}`} required value={value[key]}
                   onChange={e => onChange({...value, [key]: e.target.value})} {...props}/>
        </div>
    );
    return (
        <div className="grid gap-4 sm:grid-cols-2">
            {field("name", "Dénomination de l'entreprise", {autoComplete: "organization", maxLength: 200}, "sm:col-span-2")}
            {field("legalForm", "Forme juridique", {list: `${idPrefix}-legal-forms`, placeholder: "SAS, SARL, association…", maxLength: 100})}
            {field("number", "SIREN ou SIRET", {inputMode: "numeric", placeholder: "9 ou 14 chiffres", maxLength: 40, required: isFrance(value.country)})}
            {field("address", "Adresse du siège", {autoComplete: "billing street-address", maxLength: 255}, "sm:col-span-2")}
            {field("postalCode", "Code postal", {autoComplete: "billing postal-code", maxLength: 20})}
            {field("city", "Ville", {autoComplete: "billing address-level2", maxLength: 120})}
            {field("country", "Pays", {autoComplete: "billing country-name", maxLength: 80}, "sm:col-span-2")}
            <datalist id={`${idPrefix}-legal-forms`}>
                {LEGAL_FORMS.map(f => <option key={f} value={f}/>)}
            </datalist>
        </div>
    );
}
