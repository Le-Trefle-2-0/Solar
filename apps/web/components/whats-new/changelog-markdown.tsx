import ReactMarkdown from "react-markdown";

/** A version's « Nouveautés » (changelog/<version>.md): sections, lists and bold, nothing else */
export function ChangelogMarkdown({markdown}: {markdown: string}) {
    return (
        <div className="space-y-3 text-sm leading-relaxed">
            <ReactMarkdown
                allowedElements={["p", "h2", "h3", "ul", "ol", "li", "strong", "em", "a", "code"]}
                unwrapDisallowed
                components={{
                    h2: ({children}) => <h3 className="pt-2 text-sm font-semibold">{children}</h3>,
                    h3: ({children}) => <h4 className="pt-1 text-sm font-medium">{children}</h4>,
                    p: ({children}) => <p className="text-muted-foreground">{children}</p>,
                    ul: ({children}) => <ul className="list-disc space-y-1.5 pl-5 marker:text-muted-foreground">{children}</ul>,
                    ol: ({children}) => <ol className="list-decimal space-y-1.5 pl-5">{children}</ol>,
                    strong: ({children}) => <strong className="font-semibold text-foreground">{children}</strong>,
                    a: ({href, children}) => (
                        <a href={href} target={href?.startsWith("/") ? undefined : "_blank"} rel="noopener noreferrer"
                           className="underline underline-offset-2">{children}</a>
                    ),
                    code: ({children}) => <code className="rounded bg-muted px-1 py-0.5 text-xs">{children}</code>,
                }}>
                {markdown}
            </ReactMarkdown>
        </div>
    );
}
