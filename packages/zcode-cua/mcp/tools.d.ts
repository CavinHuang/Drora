declare var TOOL_NAMES: string[];
declare var APP_ASSOCIATION_MODE_BY_TOOL: {
    list_apps: string;
    list_windows: string;
    get_app_state: string;
    left_click: string;
    scroll: string;
    left_click_drag: string;
    type: string;
    set_value: string;
    select_text: string;
    key: string;
    perform_action: string;
    paste: string;
    request_access: string;
    stop_computer_control: string;
};
declare var SCHEMA_BY_NAME: {
    list_apps: import("zod").ZodObject<{}, import("zod/v4/core").$strict>;
    list_windows: import("zod").ZodObject<{
        app_ref: import("zod").ZodPipe<import("zod").ZodUnknown, import("zod").ZodTransform<any, unknown>>;
    }, import("zod/v4/core").$strict>;
    get_app_state: import("zod").ZodObject<{
        app_ref: import("zod").ZodPipe<import("zod").ZodUnknown, import("zod").ZodTransform<any, unknown>>;
        include_screenshot: import("zod").ZodDefault<import("zod").ZodBoolean>;
        disable_diffing: import("zod").ZodDefault<import("zod").ZodBoolean>;
        tree_shown_to_model: import("zod").ZodDefault<import("zod").ZodBoolean>;
    }, import("zod/v4/core").$strict>;
    left_click: import("zod").ZodObject<{
        target: import("zod").ZodUnknown;
        modifiers: import("zod").ZodDefault<import("zod").ZodString>;
        strategy: import("zod").ZodDefault<import("zod").ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: import("zod").ZodDefault<import("zod").ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: import("zod").ZodOptional<import("zod").ZodPipe<import("zod").ZodUnknown, import("zod").ZodTransform<any, unknown>>>;
        mouse_button: import("zod").ZodDefault<import("zod").ZodEnum<{
            left: "left";
            right: "right";
            middle: "middle";
        }>>;
        click_count: import("zod").ZodDefault<import("zod").ZodUnknown>;
    }, import("zod/v4/core").$strict>;
    scroll: import("zod").ZodObject<{
        target: import("zod").ZodUnknown;
        scroll_direction: import("zod").ZodEnum<{
            up: "up";
            down: "down";
            left: "left";
            right: "right";
        }>;
        scroll_amount: import("zod").ZodUnknown;
        strategy: import("zod").ZodDefault<import("zod").ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: import("zod").ZodDefault<import("zod").ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: import("zod").ZodOptional<import("zod").ZodPipe<import("zod").ZodUnknown, import("zod").ZodTransform<any, unknown>>>;
    }, import("zod/v4/core").$strict>;
    left_click_drag: import("zod").ZodObject<{
        from_target: import("zod").ZodUnknown;
        to: import("zod").ZodUnknown;
        modifiers: import("zod").ZodDefault<import("zod").ZodString>;
        strategy: import("zod").ZodDefault<import("zod").ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: import("zod").ZodDefault<import("zod").ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: import("zod").ZodOptional<import("zod").ZodPipe<import("zod").ZodUnknown, import("zod").ZodTransform<any, unknown>>>;
    }, import("zod/v4/core").$strict>;
    type: import("zod").ZodObject<{
        text: import("zod").ZodString;
        target: import("zod").ZodOptional<import("zod").ZodUnknown>;
        app_ref: import("zod").ZodOptional<import("zod").ZodPipe<import("zod").ZodUnknown, import("zod").ZodTransform<any, unknown>>>;
        strategy: import("zod").ZodDefault<import("zod").ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: import("zod").ZodDefault<import("zod").ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
    }, import("zod/v4/core").$strict>;
    set_value: import("zod").ZodObject<{
        target: import("zod").ZodUnknown;
        value: import("zod").ZodString;
        strategy: import("zod").ZodDefault<import("zod").ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: import("zod").ZodDefault<import("zod").ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: import("zod").ZodOptional<import("zod").ZodPipe<import("zod").ZodUnknown, import("zod").ZodTransform<any, unknown>>>;
    }, import("zod/v4/core").$strict>;
    select_text: import("zod").ZodObject<{
        target: import("zod").ZodUnknown;
        text_range: import("zod").ZodOptional<import("zod").ZodNullable<import("zod").ZodPreprocess<any, unknown>>>;
        return_state: import("zod").ZodDefault<import("zod").ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: import("zod").ZodOptional<import("zod").ZodPipe<import("zod").ZodUnknown, import("zod").ZodTransform<any, unknown>>>;
    }, import("zod/v4/core").$strict>;
    key: import("zod").ZodObject<{
        text: import("zod").ZodString;
        repeat: import("zod").ZodOptional<import("zod").ZodNullable<import("zod").ZodUnknown>>;
        hold_seconds: import("zod").ZodOptional<import("zod").ZodNullable<import("zod").ZodUnknown>>;
        app_ref: import("zod").ZodOptional<import("zod").ZodPipe<import("zod").ZodUnknown, import("zod").ZodTransform<any, unknown>>>;
        strategy: import("zod").ZodDefault<import("zod").ZodEnum<{
            auto: "auto";
            a11y: "a11y";
            event: "event";
        }>>;
        return_state: import("zod").ZodDefault<import("zod").ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
    }, import("zod/v4/core").$strict>;
    perform_action: import("zod").ZodObject<{
        target: import("zod").ZodUnknown;
        action: import("zod").ZodString;
        return_state: import("zod").ZodDefault<import("zod").ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
        app_ref: import("zod").ZodOptional<import("zod").ZodPipe<import("zod").ZodUnknown, import("zod").ZodTransform<any, unknown>>>;
    }, import("zod/v4/core").$strict>;
    paste: import("zod").ZodObject<{
        text: import("zod").ZodString;
        format: import("zod").ZodDefault<import("zod").ZodEnum<{
            text: "text";
            md: "md";
            html: "html";
        }>>;
        app_ref: import("zod").ZodOptional<import("zod").ZodPipe<import("zod").ZodUnknown, import("zod").ZodTransform<any, unknown>>>;
        return_state: import("zod").ZodDefault<import("zod").ZodEnum<{
            none: "none";
            compact: "compact";
            full: "full";
        }>>;
    }, import("zod/v4/core").$strict>;
    request_access: import("zod").ZodObject<{
        capabilities: import("zod").ZodOptional<import("zod").ZodNullable<import("zod").ZodPreprocess<any, unknown>>>;
    }, import("zod/v4/core").$strict>;
    stop_computer_control: import("zod").ZodObject<{
        reason: import("zod").ZodOptional<import("zod").ZodNullable<import("zod").ZodString>>;
    }, import("zod/v4/core").$strict>;
};
declare var TOOL_REGISTRY: {
    name: string;
    schema: any;
    annotations: {
        readOnlyHint: boolean;
        destructiveHint: boolean;
    };
}[];
declare var TOOL_REGISTRY_MAP: Map<string, any>;
declare var TOOL_DEF_BY_NAME: Map<string, any>;
declare var KILL_SWITCH_EXEMPT: Set<string>;
declare var REQUEST_CONTEXT_META_KEY: string;
declare var SUBAGENT_RUNTIME_SCOPE: string;
declare var SUBAGENT_COMPUTER_USE_UNAVAILABLE_CODE: string;
declare var SUBAGENT_COMPUTER_USE_UNAVAILABLE_MESSAGE: string;
declare function withActionPolicy(name: any, handler: any, deps: any): (input: any, extra: any) => Promise<unknown>;
export { APP_ASSOCIATION_MODE_BY_TOOL, KILL_SWITCH_EXEMPT, REQUEST_CONTEXT_META_KEY, SCHEMA_BY_NAME, SUBAGENT_COMPUTER_USE_UNAVAILABLE_CODE, SUBAGENT_COMPUTER_USE_UNAVAILABLE_MESSAGE, SUBAGENT_RUNTIME_SCOPE, TOOL_DEF_BY_NAME, TOOL_NAMES, TOOL_REGISTRY, TOOL_REGISTRY_MAP, withActionPolicy, };
