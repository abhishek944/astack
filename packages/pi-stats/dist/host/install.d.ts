export interface HostEnv {
    appHome?: string;
}
export interface LayoutNode {
    id?: string;
    type?: string;
    content?: {
        mod?: string;
        props?: Record<string, unknown>;
    };
    children?: LayoutNode[];
    size?: unknown;
    cloned_from?: unknown;
    [key: string]: unknown;
}
export interface InstallReport {
    appHome: string;
    modDirectory: string;
    written: string[];
    identical: string[];
    drifted: string[];
    layout: {
        name: string;
        path: string | null;
        backup: string | null;
        changed: boolean;
        note: string;
    };
    check: {
        ran: boolean;
        ok: boolean;
        output: string;
    };
}
export declare function appHome(env?: HostEnv): string;
/** Put the Stats bar immediately after the native tabs entry; the page itself opens as a native tab. */
export declare function patchLayout(root: LayoutNode): {
    root: LayoutNode;
    changed: boolean;
    note: string;
};
export declare function installStatsMod(options?: HostEnv & {
    layout?: string;
    force?: boolean;
    skipCheck?: boolean;
}): Promise<InstallReport>;
