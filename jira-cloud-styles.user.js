// ==UserScript==
// @name         JIRA Cloud Styles
// @namespace    https://qad.atlassian.net/
// @version      2026-12-23.2
// @description  try to take over the world!
// @author       yvasyl@softserveinc.com
// @match        https://qad.atlassian.net/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=atlassian.net
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @run-at       document-start
// ==/UserScript==

// Page mnemonics used in the "Where" comments:
//   BOARD                  - ILM project Board (Active sprints), default grouping
//   BOARD_SUBTASK_GROUPING - BOARD grouped by Sub-task (Group: Sub-task)
//   BOARD_MODAL            - work item modal opened over BOARD by clicking a card
//   BACKLOG                - ILM project Backlog
//   WORK_ITEM_VIEW         - full work item page opened by a direct link (/browse/<KEY>)
//   TRANSITION_POPUP       - popup opened from the status dropdown for a transition (e.g. Assign for Work)
//   CREATE_DIALOG          - "Create" work item dialog
//   DEV_DETAILS_MODAL      - Development details modal (opened by the "N commits" link in the Development panel)
//   CALENDAR_POPUP         - date picker calendar opened from a date field

(function() {
    'use strict';

    const page = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

    const domChangeCallbacks = [];
    let domChangeTimer = null;

    // Declared before the first applyHideFieldStyles() call, which reads it at document-start.
    const HIDDEN_FIELDS_KEY = 'userjs-hide-fields';

    blockAtlassianRegistration();

    // Applied at document-start, so the page is styled from the first paint.
    applyHideFieldStyles();
    createStyles();

    const start = () => {
        // Repeated to move both style elements after the styles Jira added to <head> while loading.
        applyHideFieldStyles();
        createStyles();
        addDevelopmentLogButton();
        showParentTicketSummary();
        addCopyTicketButton();
        addHideFieldsButton();
        highlightValidationFields();
        addCommitReviewsColumn();
        expandDescriptionInitially();
        renderBacklogInitially();
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }

    // Where: every page. When: the page DOM changes. What: runs the registered callbacks after DOM changes settle (debounced), using one observer shared by all features.
    function onDomChange(callback) {
        domChangeCallbacks.push(callback);
        if (domChangeCallbacks.length > 1) {
            return;
        }

        const debounceMs = 100;

        const run = () => {
            domChangeTimer = null;
            domChangeCallbacks.forEach((item) => {
                try {
                    item();
                } catch (error) {
                    console.error('JIRA Cloud Styles:', error);
                }
            });
        };

        new MutationObserver(() => {
            if (domChangeTimer !== null) {
                clearTimeout(domChangeTimer);
            }
            domChangeTimer = setTimeout(run, debounceMs);
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
    }

    // Where: every page on qad.atlassian.net. When: runs at document-start, before Jira loads. What: blocks Atlassian registration requests (xp.atlassian.com/v1/rgstr).
    // Verify: confirm window.fetch / XMLHttpRequest.prototype.open / navigator.sendBeacon have __userjsBlockRgstr set and no failed xp.atlassian.com/v1/rgstr requests appear in Network tab.
    function blockAtlassianRegistration() {
        const blockedUrl = 'https://xp.atlassian.com/v1/rgstr';

        const isBlocked = (url) => String(url || '').indexOf(blockedUrl) !== -1;

        const emptyResponse = () => new page.Response('{}', {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
        });

        if (typeof page.fetch === 'function' && !page.fetch.__userjsBlockRgstr) {
            const originalFetch = page.fetch;
            const patchedFetch = function(input) {
                const url = typeof input === 'string' ? input : (input && input.url) || '';
                if (isBlocked(url)) {
                    return Promise.resolve(emptyResponse());
                }
                return originalFetch.apply(this, arguments);
            };
            patchedFetch.__userjsBlockRgstr = true;
            page.fetch = patchedFetch;
        }

        if (page.XMLHttpRequest.prototype.open && !page.XMLHttpRequest.prototype.open.__userjsBlockRgstr) {
            const originalOpen = page.XMLHttpRequest.prototype.open;
            const originalSend = page.XMLHttpRequest.prototype.send;
            const patchedOpen = function(method, url) {
                this.__userjsBlockRgstr = isBlocked(url);
                return originalOpen.apply(this, arguments);
            };
            patchedOpen.__userjsBlockRgstr = true;
            page.XMLHttpRequest.prototype.open = patchedOpen;

            page.XMLHttpRequest.prototype.send = function(body) {
                if (this.__userjsBlockRgstr) {
                    const xhr = this;
                    setTimeout(() => {
                        xhr.dispatchEvent(new page.Event('load'));
                        xhr.dispatchEvent(new page.Event('loadend'));
                    }, 0);
                    return;
                }
                return originalSend.apply(this, arguments);
            };
        }

        if (page.navigator.sendBeacon && !page.navigator.sendBeacon.__userjsBlockRgstr) {
            const originalBeacon = page.navigator.sendBeacon.bind(page.navigator);
            const patchedBeacon = function(url, data) {
                if (isBlocked(url)) {
                    return true;
                }
                return originalBeacon(url, data);
            };
            patchedBeacon.__userjsBlockRgstr = true;
            page.navigator.sendBeacon = patchedBeacon;
        }
    }

    // Where: every page. When: styles are applied. What: creates the style element or moves the existing one to the end of <head> (<html> while <head> does not exist yet), and updates its text only when it changed.
    function setStyle(id, css) {
        const parent = document.head || document.documentElement;
        if (!parent) {
            return;
        }

        let style = document.getElementById(id);
        if (!style) {
            style = document.createElement('style');
            style.id = id;
        }
        if (style.textContent !== css) {
            style.textContent = css;
        }
        if (style.parentNode !== parent || parent.lastElementChild !== style) {
            parent.appendChild(style);
        }
    }

    function createStyles() {
        setStyle('userjs', `

            /* Where: all pages. When: always. What: shared gap variables used by the modal and board rules. */
            :root {
                --userjs-gap: 1rem;
                --userjs-gap-small: 0.2rem;
            }


            /* Where: BOARD. When: always, on the Board. What: outer padding of the quick filters bar and the gap below it. */
            /* Targets the quick-filters bar container on the Board (identified via the assignee filter inside it). */
            main:has([data-testid="board.content.board-wrapper"]) div:has(> div > div > [data-testid="filters.ui.filters.assignee.stateless.assignee-filter"]) {
                padding-inline: var(--userjs-gap-small) !important;
                padding-block: 0 !important;
            }
            /* Targets the parent flex/grid container wrapping the quick filters and the board columns to shrink the vertical gap between them. */
            div:has(> div > div > [data-testid="board.content.board-wrapper"]) {
                row-gap: var(--userjs-gap-small) !important;
            }

            /* Where: BOARD. When: always, on the Board. What: horizontal padding of the board columns container. */
            [data-testid="board.content.board-wrapper"] {
                padding-inline: var(--userjs-gap-small) !important;
            }

            /* Where: BOARD, BACKLOG. When: always, in the assignee filter bar. What: spacing between assignee avatars. */
            [data-testid="filters.ui.filters.assignee.stateless.assignee-filter"] > div {
                gap: 1rem;
            }

            /* Where: BOARD, BACKLOG. When: always. What: hides the Spaces / project breadcrumbs above the page title. */
            #ak-project-view-navigation > div > div > div:has([aria-label="Breadcrumbs"]) {
                display: none;
            }

            /* Where: BOARD, BACKLOG. When: always. What: removes the top padding above the board/backlog navigation and reduces its height (74px instead of 104px). */
            #ak-project-view-navigation > div {
                padding-top: 0 !important;
                min-height: 74px !important;
            }

            /* Where: BOARD. When: always. What: vertical gap between swimlanes (rows of stories). */
            [data-testid="board.content.board-wrapper"] > div {
                gap: 3px;
            }

            /* Where: BOARD_SUBTASK_GROUPING. When: only when the board is grouped by Sub-task (Group: Sub-task). What: orders the group header as icon, key, status first, then summary, sub-tasks, epic and assignee. */
            [data-testid="board.content.board-wrapper"] [role="heading"]:has(> span > button[aria-label^="Status:"]) {
                /* Move issue-type icon (div[role="presentation"]) and issue key link (a) to the very front. */
                > div[role="presentation"],
                > a {
                    order: -2;
                }
                /* Place the parent story's Status dropdown immediately after the issue key, before the summary. */
                /* flex-shrink: 0 stops a long summary from squeezing the status, so its text is not cut off. */
                > span:has(> button[aria-label^="Status:"]) {
                    order: -1;
                    flex-shrink: 0 !important;
                }
                /* Same minimum width for short statuses (Test, Work); longer ones grow to fit their text. */
                /* Verify: group by Sub-task and confirm each group status is at least 72px wide with its full text visible, also next to a long summary. */
                > span > button[aria-label^="Status:"] {
                    min-width: 72px !important;

                    /* Content wrapper (status text + down icon): fills the whole button width. */
                    > span {
                        flex: 1 1 auto !important;
                    }
                    /* Down icon: pushed to the right edge of the button instead of following the text. */
                    /* Verify: the down icons of short statuses (Test, Work) sit at the right edge of the button. */
                    > span > span:last-child {
                        margin-inline-start: auto !important;
                    }
                }
            }

            /* Where: BACKLOG. When: only while the Search backlog box contains text. What: compacts vertical gaps and hides empty lists, the inline create row, the divider and the workload-by-assignee trigger. */
            /* :not(:placeholder-shown) matches only when the search input has user text. */
            [data-ssr-placeholder-replace="backlog-content-container"]:has(input[data-testid="software-filters.ui.stateless.search-field"]:not(:placeholder-shown)) {
                /* Hide sprint/backlog sections that have 0 matching items. */
                [data-testid="software-backlog.backlog-content.scrollable"] {
                    li:has([data-testid="software-backlog.card-list.fast-virtual-list.empty-card-list"]) {
                        display: none !important;
                    }
                }
                /* Remove spacing below each sprint/backlog list container. */
                [data-testid*="software-backlog.card-list.container"] {
                    margin-bottom: 0 !important;
                }
                /* Hide the "+ Create" inline row at the bottom of each list. */
                [data-testid="software-backlog.card-list.inline-work-item-create.trigger-wrapper"] {
                    display: none !important;
                }
                /* Hide horizontal dividers between lists. */
                [data-testid="software-backlog.card-list.divider.container"] {
                    display: none !important;
                }
                /* Hide the "Workload by assignee" header button container. */
                [data-testid*="software-backlog.card-list.container"] div:has([data-testid="software-backlog.card-list.work-load-by-assignee.entry-point-button-trigger"]) {
                    display: none !important;
                }
            }

            /* Where: BOARD_MODAL (modal shown over BOARD after clicking a card). When: modal is open (URL has selectedIssue= and issueViewVariant=modern). What: full-size modal with a 1rem margin. Legacy selectors kept as fallback. */
            /* Outer positioner: pins the modal 1rem from all viewport edges (modern: work-item-modal, legacy: issue-modal). */
            div[data-testid="work-item-modal.modal-dialog--positioner"],
            div[data-testid="issue.views.issue-details.issue-modal.modal-dialog--positioner"] {
                inset-block-start: var(--userjs-gap) !important;
                margin-inline: var(--userjs-gap) !important;
                width: calc(100vw - var(--userjs-gap) * 2) !important;
                max-width: calc(100vw - var(--userjs-gap) * 2) !important;
                height: calc(100svh - var(--userjs-gap) * 2) !important;
                max-height: calc(100svh - var(--userjs-gap) * 2) !important;
            }
            /* Dialog surface: stretches to fill 100% of the positioner. */
            [data-testid="work-item-modal.modal-dialog"],
            [data-testid="issue.views.issue-details.issue-modal.modal-dialog"] {
                width: 100% !important;
                max-width: 100% !important;
                height: 100% !important;
                max-height: 100% !important;
            }
            /* Direct child wrapper inside the positioner/dialog: keeps inner scrollable panes aligned with the full viewport height. */
            div[data-testid="work-item-modal.modal-dialog--positioner"] > div,
            [data-testid="issue.views.issue-details.issue-modal.modal-dialog"] > div {
                height: calc(100svh - var(--userjs-gap) * 2) !important;
                max-height: calc(100svh - var(--userjs-gap) * 2) !important;
            }

            /* Where: BOARD (card). When: always, on every card. What: compacts vertical margins, places passive fields (labels, estimates, etc.) on one wrapping row, and puts the larger issue key on the same footer row as the remaining icons when there is enough room. */
            /* Card inner container: switches from vertical stack to wrapping flex so passive-field chips can sit side-by-side. */
            [data-testid="board.content.cell.card.card-color-line"] {
                display: flex !important;
                flex-wrap: wrap !important;
                align-items: center !important;
                padding-bottom: 4px !important;
            }
            /* Tight vertical spacing between card rows. */
            [data-testid="board.content.cell.card.card-color-line"] > * {
                margin-bottom: 4px !important;
            }
            /* Summary header row (:first-child): single-column grid so summary text uses the full card width instead of reserving a column for hover buttons. */
            [data-testid="board.content.cell.card.card-color-line"] > :first-child {
                margin-top: 4px !important;
                position: relative !important;
                grid-template-columns: 1fr !important;
                padding-right: 6px !important;
            }
            /* Removes Jira's fade/spacer pseudo-element before the summary text. */
            [data-testid="board.content.cell.card.card-color-line"] > :first-child > :first-child > :first-child::before {
                display: none !important;
            }
            /* Inline-edit pencil button wrapper: offset left of the "..." menu button when hovering the card. */
            [data-testid="board.content.cell.card.card-color-line"] > :first-child > :first-child > :nth-child(2) {
                right: 26px !important;
            }
            /* Card "..." actions button wrapper: floats over the top-right corner of the summary row instead of taking grid space. */
            [data-testid="board.content.cell.card.card-color-line"] > :first-child > :nth-child(2) {
                position: absolute !important;
                top: 0 !important;
                right: 4px !important;
                z-index: 1 !important;
            }
            /* Light-mode surface and border for the floating edit / "..." buttons so they stay legible over summary text. */
            [data-testid="board.content.cell.card.card-color-line"] > :first-child > :first-child > :nth-child(2) button,
            [data-testid="board.content.cell.card.card-color-line"] > :first-child > :nth-child(2) button {
                background-color: #ffffff !important;
                border: 1px solid #dcdfe4 !important;
                border-radius: 3px !important;
            }
            [data-testid="board.content.cell.card.card-color-line"] > :first-child > :first-child > :nth-child(2) button:hover,
            [data-testid="board.content.cell.card.card-color-line"] > :first-child > :nth-child(2) button:hover {
                background-color: #dcdfe4 !important;
                border-color: #b3b9c4 !important;
            }
            /* Dark-mode surface and border for the same floating edit / "..." buttons. */
            html[data-color-mode="dark"] [data-testid="board.content.cell.card.card-color-line"] > :first-child > :first-child > :nth-child(2) button,
            html[data-color-mode="dark"] [data-testid="board.content.cell.card.card-color-line"] > :first-child > :nth-child(2) button {
                background-color: #22272b !important;
                border-color: #454f59 !important;
            }
            html[data-color-mode="dark"] [data-testid="board.content.cell.card.card-color-line"] > :first-child > :first-child > :nth-child(2) button:hover,
            html[data-color-mode="dark"] [data-testid="board.content.cell.card.card-color-line"] > :first-child > :nth-child(2) button:hover {
                background-color: #38414a !important;
                border-color: #738496 !important;
            }
            /* Footer row (:last-child): no extra bottom margin. */
            [data-testid="board.content.cell.card.card-color-line"] > :last-child {
                margin-bottom: 0 !important;
            }
            /* Non-passive rows (summary, footer, etc.) each span the full 100% card width. */
            [data-testid="board.content.cell.card.card-color-line"] > :not([data-board-card-passive-field]) {
                flex: 0 0 100% !important;
                max-width: 100% !important;
                box-sizing: border-box !important;
            }
            /* Passive fields (labels, severity, time estimate, etc.) shrink-to-fit so multiple chips share one row. */
            [data-testid="board.content.cell.card.card-color-line"] > [data-board-card-passive-field] {
                flex: 0 1 auto !important;
                max-width: 100% !important;
                padding-right: 0 !important;
                box-sizing: border-box !important;
            }
            /* Where: BOARD (card footer). When: always, for cards that show days-in-column. What: smaller clock icon and day text, tighter gap between them. */
            [data-testid="board.content.cell.card.card-color-line"] [aria-label*="day in column"],
            [data-testid="board.content.cell.card.card-color-line"] [aria-label*="days in column"] {
                font-size: 10px !important;
                gap: 2px !important;
            }
            [data-testid="board.content.cell.card.card-color-line"] [aria-label*="day in column"] svg,
            [data-testid="board.content.cell.card.card-color-line"] [aria-label*="days in column"] svg {
                width: 10px !important;
                height: 10px !important;
            }
            /* Card footer row: wraps cleanly when narrow, keeps issue key and right-hand icons on one line when wide enough. */
            [data-testid="board.content.cell.card.card-color-line"] > div:last-child {
                flex-wrap: wrap !important;
                align-items: center !important;
                row-gap: 0.25rem !important;
                column-gap: 4px !important;
                padding-inline: 8px !important;

                /* Left footer group: issue-type icon + enlarged issue key link. */
                > div:first-child {
                    flex: 1 0 auto !important;
                    align-items: center !important;
                    gap: 4px !important;

                    a {
                        font-size: 1.15rem !important;
                        line-height: 1.2 !important;
                        padding-block: 0.2rem !important;
                        white-space: nowrap !important;
                    }
                }

                /* Right footer group: days-in-column, priority icon, assignee avatar (pinned to the right edge). */
                > div:last-child {
                    flex: 0 0 auto !important;
                    margin-left: auto !important;
                    justify-content: flex-end !important;
                    gap: 4px !important;
                }
            }

            /* Where: TRANSITION_POPUP. When: any transition popup (status dropdown, e.g. Assign for Work). What: full-size popup with a 1rem margin. */
            div[data-testid="issue-transition.ui.issue-transition-modal--positioner"] {
                inset-block-start: var(--userjs-gap) !important;
            }
            [data-testid="issue-transition.ui.issue-transition-modal"] {
                width: calc(100vw - var(--userjs-gap) * 2) !important;
                max-width: calc(100vw - var(--userjs-gap) * 2) !important;
                height: calc(100svh - var(--userjs-gap) * 2) !important;
                max-height: calc(100svh - var(--userjs-gap) * 2) !important;
            }

            /* Where: WORK_ITEM_VIEW, BOARD_MODAL. When: always. What: reduces the gaps in the header, main column, status area and sidebar, and the resize handle margin. */
            #jira-issue-header {
                padding-bottom: 0 !important;
            }
            [data-testid="work-item-layout.header-container"] {
                padding: 8px 12px 4px 16px !important;
                margin: 0 0 4px 0 !important;
            }
            [data-testid="work-item-layout.main-content-container"] {
                padding-inline: 16px 8px !important;
            }
            [data-testid="work-item-layout.layout-sidebar.sticky-status-container"] {
                padding-top: 12px !important;
            }
            /* Where: WORK_ITEM_VIEW, BOARD_MODAL. When: wide screens (2K, about 2560px), where Jira adds about 304px side padding. What: removes that side padding from the content and sidebar columns. */
            [data-testid="work-item-layout.content-section"] {
                padding-left: 0 !important;
            }
            [data-testid="work-item-layout.sidebar-section"] {
                padding-right: 0 !important;
            }
            [data-testid="work-item-layout.sidebar-section"] > div {
                padding-right: 12px !important;
            }
            [data-component-selector="jira-issue-view-common-component-resize-handle"] {
                margin-inline: -8px !important;
            }

            /* Where: WORK_ITEM_VIEW, BOARD_MODAL (Description field). When: always. What: reserves 24px for the hover "More actions" button so hovering over the description or its images does not shrink the content and cause a layout jump. */
            [data-testid="work-item-field.rich-text.description.trailing-actions"] {
                min-width: 24px !important;
            }


            /* Where: TRANSITION_POPUP, WORK_ITEM_VIEW, BOARD_MODAL (any multi-select field). When: the field has selected chips. What: stops chips from being clipped by using auto height. */
            div[data-multi-value-tag-like="true"] {
                height: auto;
            }

            /* Where: TRANSITION_POPUP (Create Sub-Tasks transition). When: multi-select field customfield_10891 has chips. What: chips are at least 180px wide. */
            [data-testid="issue-transition.ui.modal.field-renderer.field.customfield_10891"] {
                div[data-multi-value-tag-like="true"] {
                    height: auto;
                    min-width: 180px;
                }
            }

            /* Where: every page (top navigation bar). When: always. What: hides the "Jira Cloud" text next to the logo. */
            [data-testid="atlassian-navigation--product-home--container--title"] {
                display: none !important;
            }


            /* Where: DEV_DETAILS_MODAL (header). When: modal is open. What: styles the "Create review" button. */
            #userjs-development-log-button {
                margin-inline-end: 0.75rem;
                padding: 0.25rem 0.6rem;
                border: 1px solid currentColor;
                border-radius: 3px;
                background: transparent;
                color: inherit;
                cursor: pointer;
                font: inherit;
                font-size: 0.85rem;
                line-height: 1.4;
            }


            /* Where: WORK_ITEM_VIEW, BOARD_MODAL (breadcrumbs row). When: always. What: inline layout for the breadcrumbs and copy button. */
            *:has(> #userjs-copy-ticket-button) {
                display: flex !important;
                align-items: center;
                min-width: 0;
            }
            [data-component-selector="breadcrumbs-wrapper"]:has(~ #userjs-copy-ticket-button) {
                flex: 0 0 auto;
            }

            /* Where: WORK_ITEM_VIEW, BOARD_MODAL (above the summary field). When: the work item has a parent. What: full-width parent summary row above the summary and toolbar buttons. */
            *:has(> #userjs-parent-summary) {
                flex-wrap: wrap !important;
                min-width: 0;
            }
            #userjs-parent-summary {
                display: flex;
                align-items: center;
                gap: 6px;
                flex: 0 0 100%;
                width: 0;
                min-width: 100%;
                font-size: 16px;
                line-height: 1.4;
                opacity: 0.8;
            }
            .userjs-parent-summary-text {
                min-width: 0;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .userjs-summary-icon {
                flex: 0 0 auto;
                width: 18px;
                height: 18px;
                display: block;
            }

            /* Where: WORK_ITEM_VIEW, BOARD_MODAL (work item summary heading). When: always. What: smaller, whiter font and issue-type icon for the summary read view. */
            [data-testid="issue-field-single-line-text-inline-edit-heading.ui.single-line-text-heading.read-view"] {
                display: flex !important;
                align-items: flex-start;
                gap: 6px;
            }
            [data-testid="issue-field-single-line-text-inline-edit-heading.ui.single-line-text-heading.read-view"] > .userjs-summary-icon {
                width: 16px;
                height: 16px;
                margin-top: 3px;
            }
            html[data-color-mode="dark"] [data-testid="issue-field-single-line-text-inline-edit-heading.ui.single-line-text-heading.read-view"],
            html[data-color-mode="dark"] [data-testid="issue-field-single-line-text-inline-edit-heading.ui.single-line-text-heading.read-view"] h1 {
                color: #ffffff !important;
            }

            /* Where: WORK_ITEM_VIEW (breadcrumbs). When: always. What: hides the Space / project item in the breadcrumbs. */
            [data-component-selector="breadcrumbs-wrapper"] {
                [data-testid="issue.views.issue-base.foundation.breadcrumbs.project.container"] {
                    display: none;
                }
            }


            /* Where: CALENDAR_POPUP (any date picker, e.g. Due date in TRANSITION_POPUP or Target Date in WORK_ITEM_VIEW). When: the calendar is open. What: Saturday and Sunday shown in red. */
            [data-testid$="--calendar--week"] > [role="gridcell"] > [aria-label*="Sunday"],
            [data-testid$="--calendar--week"] > [role="gridcell"] > [aria-label*="Saturday"] {
                color: #ff00007a;
            }


            /* Where: WORK_ITEM_VIEW, BOARD_MODAL (Details side panel). When: always. What: reduces horizontal padding on the Details content wrapper and its fields, and adds a dashed separator line between fields. */
            /* Outer padding wrapper around the Details fields list. */
            [data-testid="work-item-layout.details-section-wrapper"] > div div:has([data-testid="work-item.ui.components.tab.details-content"]) {
                padding-left: 2px !important;
                padding-right: 2px !important;
            }
            /* Individual Details field rows (e.g. Assignee, Reporter, Sprint): tighter padding, no min-height, dashed bottom divider. */
            [data-testid="work-item.ui.components.tab.details-content"] [data-testid^="work-item-field."][data-testid$="-field"] {
                padding-inline: 4px !important;
                min-height: 0 !important;
                border-bottom: 1px dashed #7e818896;
            }
            /* Inner field grid/flex wrapper: compacts vertical spacing between rows. */
            [data-testid="work-item.ui.components.tab.details-content"] [data-testid^="work-item-field."][data-testid$="-field"] > div > div {
                margin-block: 2px !important;
                min-height: 0 !important;
            }
            /* Field label: removes Jira's vertical translateY offset so the label aligns with the compact row. */
            [data-testid="work-item.ui.components.tab.details-content"] [data-testid^="work-item-field."][data-testid$="-field"] label[data-testid$=".label"] {
                transform: none !important;
            }

            /* Where: WORK_ITEM_VIEW, BOARD_MODAL (right sidebar). When: always. What: larger panel names (Details, Development, Automation, Apps). The text sits in a leaf span with its own font-size, so that span is targeted. */
            [data-testid="work-item-layout.details-section-collapsible-section"] span:not(:has(> *)),
            [data-testid="work-item-layout.automation-section-collapsible-section"] span:not(:has(> *)),
            [data-testid="work-item-layout.layout-sidebar.ecosystem-apps-collapsible-section"] span:not(:has(> *)),
            [data-testid="work-item-layout.layout-sidebar.reorder-section.dev"] h2 {
                font-size: 18px !important;
                line-height: 24px !important;
            }

            /* Where: WORK_ITEM_VIEW, BOARD_MODAL (Details side panel, Assignee field). When: hovering over the Assignee field. What: makes the "Assign to me" button colorful and twice wider (48px instead of 24px). */
            [data-testid="field-assignee-assign-to-me.button"] {
                width: 48px !important;
                min-width: 48px !important;
                background: linear-gradient(135deg, #f43f5e, #8b5cf6, #06b6d4) !important;
                color: #ffffff !important;
                border-radius: 4px !important;
                transition: filter 0.15s ease;
            }
            [data-testid="field-assignee-assign-to-me.button"]:hover {
                filter: brightness(1.15);
            }

            /* Where: WORK_ITEM_VIEW, BOARD_MODAL (Activity section, worklog entries). When: an entry is hovered or focused. What: enlarges the Edit and Delete icon buttons (36px instead of 20px) and their icons (20px instead of 12px). */
            button[aria-label="Edit"],
            button[aria-label="Delete"] {
                width: 26px !important;
                height: 26px !important;
                min-width: 26px !important;
                padding: 6px !important;
                border-radius: 6px !important;
            }
            button[aria-label="Edit"] svg,
            button[aria-label="Delete"] svg {
                width: 20px !important;
                height: 20px !important;
            }

            /* Where: WORK_ITEM_VIEW, BOARD_MODAL (Activity section). When: always. What: enlarges the Activity Show filter buttons (All, Comments, History, Work log, Approvals) and colors Comments and Work log. */
            [aria-label="Show"] {
                gap: 6px !important;
            }
            [aria-label="Show"] [role="tab"] {
                height: 24px !important;
                min-width: 36px !important;
                padding: 4px 10px !important;
                font-size: 16px !important;
                border-radius: 6px !important;
            }
            [aria-label="Show"] [role="tab"] svg {
                width: 20px !important;
            }
            [aria-label="Show"] [data-testid="work-item-activity-feed.ui.buttons.Comments"] {
                background-color: #0ea5e933 !important;
                color: #38bdf8 !important;
                border: 1px solid #38bdf866 !important;
            }
            [aria-label="Show"] [data-testid="work-item-activity-feed.ui.buttons.Comments"][aria-selected="true"] {
                background-color: #0ea5e955 !important;
                border-color: #38bdf8 !important;
            }
            [aria-label="Show"] [data-testid="work-item-activity-feed.ui.buttons.Worklog"] {
                background-color: #22c55e33 !important;
                color: #4ade80 !important;
                border: 1px solid #4ade8066 !important;
            }
            [aria-label="Show"] [data-testid="work-item-activity-feed.ui.buttons.Worklog"][aria-selected="true"] {
                background-color: #22c55e55 !important;
                border-color: #4ade80 !important;
            }


            /* Where: WORK_ITEM_VIEW, BOARD_MODAL (next to the breadcrumbs). When: always. What: styles the copy ticket and parent button (icon, hover and press effects). */
            #userjs-copy-ticket-button {
                flex: 0 0 auto;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                margin-inline: 0.5rem 0.35rem;
                padding: 2px;
                border: 0;
                background: transparent;
                color: inherit;
                cursor: pointer;
                line-height: 0;
                transform: scale(1);
                transition: transform 0.15s ease;

                &:hover {
                    transform: scale(1.2);
                }

                &:active {
                    transform: scale(0.85);
                }

                &:focus:not(:focus-visible) {
                    outline: none;
                }

                & svg {
                    width: 14px;
                    height: 14px;
                    display: block;
                }
            }

            /* Where: TRANSITION_POPUP, CREATE_DIALOG. When: a validation banner says "... is required". What: highlights the field named in the banner (see highlightValidationFields). */
            .userjs-validation-error > label {
                color: var(--ds-text-danger, #ff8f73) !important;
            }
            .userjs-validation-error > label + div {
                box-shadow: 0 0 0 2px var(--ds-border-danger, #f87462);
                border-radius: 6px;
            }
            /* Where: CREATE_DIALOG. When: the field label is nested inside its row. What: highlights the whole row instead of only the label. */
            .userjs-validation-error:not(:has(> label)) {
                box-shadow: 0 0 0 2px var(--ds-border-danger, #f87462);
                border-radius: 6px;
            }
            .userjs-validation-error:not(:has(> label)) label {
                color: var(--ds-text-danger, #ff8f73) !important;
            }

            /* Where: DEV_DETAILS_MODAL. When: modal is open. What: widens the modal to 95% of the viewport width. */
            [data-testid="development-details.main.modal-dialog"] {
                --modal-dialog-width: 95vw !important;
            }

            /* Where: DEV_DETAILS_MODAL (Commits tab). When: the Reviews column is injected. What: styling for the Reviews column and its status badges. */
            [data-userjs="commit-reviews-header"],
            [data-userjs="commit-reviews"] {
                vertical-align: middle;
            }
            .userjs-commit-row > td {
                border-bottom: 1px solid var(--ds-border, #3b4754) !important;
            }
            .userjs-commit-reviews {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 0.35rem;
            }
            .userjs-commit-review {
                display: flex;
                align-items: center;
                gap: 0.4rem;
                max-width: 100%;
                white-space: nowrap;
            }
            .userjs-commit-review a {
                color: var(--ds-link, #579dff);
                font-weight: 500;
                text-decoration: none;
            }
            .userjs-commit-review a:hover {
                text-decoration: underline;
            }
            .userjs-commit-review-status {
                flex: 0 0 auto;
                padding: 0 0.35rem;
                border-radius: 3px;
                font-size: 11px;
                font-weight: 700;
                letter-spacing: 0.02em;
                line-height: 1.6;
                text-transform: uppercase;
                background: var(--ds-background-neutral, #3d474f);
                color: var(--ds-text-subtle, #c7d1db);
            }
            /* Completed / positive review states -> green badge. */
            .userjs-commit-review-status[data-state="CLOSED"],
            .userjs-commit-review-status[data-state="MERGED"],
            .userjs-commit-review-status[data-state="APPROVED"],
            .userjs-commit-review-status[data-state="SUMMARIZE"] {
                background: var(--ds-background-success, #37471f);
                color: var(--ds-text-success, #d3f1a7);
            }
            /* Active / in-progress review states -> blue badge. */
            .userjs-commit-review-status[data-state="OPEN"],
            .userjs-commit-review-status[data-state="DRAFT"],
            .userjs-commit-review-status[data-state="REVIEW"],
            .userjs-commit-review-status[data-state="APPROVAL"],
            .userjs-commit-review-status[data-state="PENDING"] {
                background: var(--ds-background-information, #1c2b41);
                color: var(--ds-text-information, #85b8ff);
            }
            /* Rejected / abandoned review states -> red badge. */
            .userjs-commit-review-status[data-state="DECLINED"],
            .userjs-commit-review-status[data-state="REJECTED"],
            .userjs-commit-review-status[data-state="DEAD"],
            .userjs-commit-review-status[data-state="ABANDONED"] {
                background: var(--ds-background-danger, #42221f);
                color: var(--ds-text-danger, #fd9891);
            }

            /* Where: DEV_DETAILS_MODAL (Commits table). When: a commit row has a copy-hash button. What: aligns the copy button with the commit link. */
            /* Flex row holding the commit hash link and the copy-hash button. */
            [data-testid="development-details.main.commits-tab.repositories.commits-table"] td:has(button [aria-label*="Copy commit hash"]) > span > div {
                align-items: center !important;
                gap: 4px !important;
            }
            /* Commit hash link wrapper: prevents Jira's fixed width from pushing the copy button away. */
            [data-testid="development-details.main.commits-tab.repositories.commits-table"] td:has(button [aria-label*="Copy commit hash"]) > span > div > span:first-child {
                width: auto !important;
                flex: 0 0 auto !important;
            }
            /* Copy-hash button wrapper: removes Jira's offset/transform so it sits inline with the hash text. */
            [data-testid="development-details.main.commits-tab.repositories.commits-table"] td:has(button [aria-label*="Copy commit hash"]) div:has(> div > span > button) {
                margin: 0 !important;
                padding: 0 !important;
                transform: none !important;
                align-items: center !important;
            }
            /* Reveal the copy-hash button at full opacity whenever the row or cell is hovered or focused. */
            [data-testid="development-details.main.commits-tab.repositories.commits-table"] tr:hover td div:has(> div > span > button),
            [data-testid="development-details.main.commits-tab.repositories.commits-table"] td:hover div:has(> div > span > button),
            [data-testid="development-details.main.commits-tab.repositories.commits-table"] tr:focus-within td div:has(> div > span > button) {
                opacity: 1 !important;
            }

            /* Where: WORK_ITEM_VIEW, BOARD_MODAL (header toolbar). When: always. What: styles the Hide fields toggle button and its popover panel. */
            #userjs-hide-fields-button {
                position: relative;
                flex: 0 0 auto;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 32px;
                height: 32px;
                margin: 0;
                padding: 0;
                border: 0;
                border-radius: var(--ds-radius-medium, 6px);
                background: transparent;
                color: inherit;
                cursor: pointer;
            }
            #userjs-hide-fields-button::after {
                content: "";
                position: absolute;
                inset: var(--ds-space-0, 0);
                border-style: solid;
                border-width: var(--ds-border-width, 1px);
                border-color: var(--ds-border, #0b120e24);
                border-radius: inherit;
                pointer-events: none;
            }
            #userjs-hide-fields-button:hover,
            #userjs-hide-fields-button[aria-expanded="true"] {
                background: color-mix(in srgb, currentColor 14%, transparent);
            }
            #userjs-hide-fields-button:focus:not(:focus-visible) {
                outline: none;
            }
            #userjs-hide-fields-button svg {
                width: 16px;
                height: 16px;
                display: block;
            }
            #userjs-hide-fields-panel {
                position: fixed;
                z-index: 10000;
                box-sizing: border-box;
                min-width: 280px;
                max-width: 360px;
                max-height: min(70vh, 480px);
                overflow: auto;
                padding: 0.35rem 0;
                border: 1px solid var(--ds-border, #3b4754);
                border-radius: 6px;
                background: var(--ds-surface-overlay, #282e33);
                color: var(--ds-text, inherit);
                box-shadow: var(--ds-shadow-overlay, 0 8px 16px rgba(0, 0, 0, 0.36));
                font: inherit;
                font-size: 14px;
            }
            #userjs-hide-fields-panel[hidden] {
                display: none;
            }
            .userjs-hide-fields-group {
                padding: 0.45rem 0.75rem 0.15rem;
                font-size: 11px;
                font-weight: 700;
                letter-spacing: 0.04em;
                text-transform: uppercase;
                opacity: 0.7;
            }
            .userjs-hide-fields-item {
                display: flex;
                align-items: flex-start;
                gap: 0.5rem;
                margin: 0;
                padding: 0.3rem 0.75rem;
                cursor: pointer;
            }
            .userjs-hide-fields-item:hover {
                background: color-mix(in srgb, currentColor 10%, transparent);
            }
            .userjs-hide-fields-item input {
                flex: 0 0 auto;
                margin: 0.15rem 0 0;
            }

        `);
    }

    // Where: DEV_DETAILS_MODAL (modal header). When: modal opened from a work item's Development panel. What: adds the "Create review" button, which opens the review form with the issue key and summary.
    // The summary is read from the work item heading (WORK_ITEM_VIEW and BOARD_MODAL).
    // Verify: open a work item with commits, click "N commit(s)" in Development, confirm "Create review" button appears in the modal header and opens the review form pre-filled with the key and summary.
    function addDevelopmentLogButton() {
        const titleSelector = '[data-testid="development-details.main.details-header.development-details-header-title"]';
        const buttonId = 'userjs-development-log-button';

        const inject = () => {
            const title = document.querySelector(titleSelector);
            if (!title) {
                return;
            }

            const header = title.closest('[data-test-id="development-details.main.details-header.header-container"]');
            const titleRow = header && header.firstElementChild;
            if (!titleRow || titleRow.querySelector('#' + buttonId)) {
                return;
            }

            const button = document.createElement('button');
            button.id = buttonId;
            button.type = 'button';
            button.textContent = 'Create review';
            button.addEventListener('click', () => {
                const key = getIssueKey(title);
                const summary = getIssueSummary();
                const url = 'https://fisheye.qad.com/cru/create?issueKey='
                    + encodeURIComponent(key)
                    + '&issueSummary='
                    + encodeURIComponent(summary);
                page.open(url, '_blank', 'noopener');
            });

            const feedbackButton = titleRow.querySelector('button');
            if (feedbackButton) {
                titleRow.insertBefore(button, feedbackButton);
            } else {
                titleRow.appendChild(button);
            }
        }

        const getIssueKey = (title) => {
            const fromTitle = title.textContent.trim().match(/([A-Z][A-Z0-9]+-\d+)\s*$/);
            if (fromTitle) {
                return fromTitle[1];
            }

            const keyLink = document.querySelector('[data-testid="issue.views.issue-base.foundation.breadcrumbs.current-issue.item"]');
            return keyLink ? keyLink.textContent.trim() : '';
        }

        const getIssueSummary = () => {
            const heading = document.querySelector('[data-testid="work.item.summary.heading"], [data-testid="issue.views.issue-base.foundation.summary.heading"]');
            return heading ? heading.textContent.trim() : '';
        }

        onDomChange(inject);
        inject();
    }

    // Where: WORK_ITEM_VIEW, BOARD_MODAL (before the summary field wrapper). When: the work item has a parent. What: shows the parent summary text (with its issue-type icon) before the summary field, and adds the current issue-type icon to the summary read view.
    // Re-checked on every DOM change.
    // Verify: on a child work item, confirm #userjs-parent-summary appears above the summary with the parent icon/text and #userjs-current-summary-icon appears beside the H1; on a work item without a parent, confirm only #userjs-current-summary-icon appears.
    function showParentTicketSummary() {
        const parentSelector = '[data-testid="issue-field-parent.ui.view-link"]';
        const breadcrumbsSelector = '[data-component-selector="breadcrumbs-wrapper"]';
        const parentBreadcrumbSelector = '[data-component-selector="breadcrumbs-wrapper"] [data-testid="issue.views.issue-base.foundation.breadcrumbs.parent-issue.item"]';
        const currentBreadcrumbSelector = '[data-testid="issue.views.issue-base.foundation.breadcrumbs.current-issue.item"]';
        const summaryWrapperSelector = '[data-testid="work-item-layout.layout-header.summary-field-wrapper"]';
        const readViewSelector = '[data-testid="issue-field-single-line-text-inline-edit-heading.ui.single-line-text-heading.read-view"]';
        const parentIconSelector = '[data-component-selector="breadcrumbs-wrapper"] [data-testid="issue.views.issue-base.foundation.issue-parent-switcher.button"] img';
        const currentIconSelector = '[data-component-selector="breadcrumbs-wrapper"] [data-testid*="issue-type"] img';
        const summaryId = 'userjs-parent-summary';
        const currentIconId = 'userjs-current-summary-icon';
        const summaryByParentKey = new Map();
        const inflightKeys = new Set();
        const failedKeys = new Set();
        const maxCachedParents = 100;

        const rememberParentSummary = (key, summary) => {
            if (!key || !summary) {
                return;
            }
            summaryByParentKey.delete(key);
            summaryByParentKey.set(key, summary);
            while (summaryByParentKey.size > maxCachedParents) {
                summaryByParentKey.delete(summaryByParentKey.keys().next().value);
            }
        };

        const getParentKeyFromBreadcrumbs = () => {
            const parentItem = document.querySelector(parentBreadcrumbSelector);
            const fromItem = parentItem && parentItem.textContent.trim().match(/^([A-Z][A-Z0-9]+-\d+)$/);
            if (fromItem) {
                return fromItem[1];
            }

            const breadcrumbs = document.querySelector(breadcrumbsSelector);
            if (!breadcrumbs) {
                return '';
            }
            const currentItem = breadcrumbs.querySelector(currentBreadcrumbSelector);
            const links = [...breadcrumbs.querySelectorAll('a')];
            const parentLink = links.find((link) => link !== currentItem && /^[A-Z][A-Z0-9]+-\d+$/.test(link.textContent.trim()));
            return parentLink ? parentLink.textContent.trim() : '';
        };

        const fetchParentSummary = (key) => {
            if (!key || summaryByParentKey.has(key) || inflightKeys.has(key) || failedKeys.has(key)) {
                return;
            }
            inflightKeys.add(key);
            page.fetch('/rest/api/3/issue/' + encodeURIComponent(key) + '?fields=summary', { credentials: 'include' })
                .then((response) => {
                    if (!response.ok) {
                        throw new Error('parent summary lookup failed');
                    }
                    return response.json();
                })
                .then((issue) => {
                    const summary = issue && issue.fields && issue.fields.summary ? String(issue.fields.summary).trim() : '';
                    if (summary) {
                        rememberParentSummary(key, summary);
                        inject();
                    } else {
                        failedKeys.add(key);
                    }
                })
                .catch(() => {
                    failedKeys.add(key);
                })
                .finally(() => {
                    inflightKeys.delete(key);
                });
        };

        const syncIcon = (container, iconId, sourceImg) => {
            let icon = container.querySelector('#' + iconId);
            if (!sourceImg || !sourceImg.src) {
                if (icon) {
                    icon.remove();
                }
                return;
            }
            if (!icon) {
                icon = document.createElement('img');
                icon.id = iconId;
                icon.className = 'userjs-summary-icon';
            }
            if (icon.src !== sourceImg.src) {
                icon.src = sourceImg.src;
            }
            if (icon.alt !== (sourceImg.alt || '')) {
                icon.alt = sourceImg.alt || '';
            }
            if (container.firstElementChild !== icon) {
                container.prepend(icon);
            }
        };

        const inject = () => {
            const readView = document.querySelector(readViewSelector);
            if (readView) {
                syncIcon(readView, currentIconId, document.querySelector(currentIconSelector));
            }

            const summaryWrapper = document.querySelector(summaryWrapperSelector);
            if (!summaryWrapper) {
                return;
            }

            const parentLink = document.querySelector(parentSelector);
            let summaryEl = document.getElementById(summaryId);
            let summary = '';

            if (parentLink) {
                const text = parentLink.textContent.trim();
                const match = text.match(/^([A-Z][A-Z0-9]+-\d+)\s+([\s\S]+)$/);
                if (match) {
                    summary = match[2].trim();
                    rememberParentSummary(match[1], summary);
                } else {
                    summary = text.replace(/^[A-Z][A-Z0-9]+-\d+\s+/, '');
                }
            } else {
                const parentKey = getParentKeyFromBreadcrumbs();
                if (parentKey) {
                    summary = summaryByParentKey.get(parentKey) || '';
                    if (!summary) {
                        fetchParentSummary(parentKey);
                    }
                }
            }

            if (!summary) {
                if (summaryEl) {
                    summaryEl.remove();
                }
                return;
            }

            if (!summaryEl) {
                summaryEl = document.createElement('div');
                summaryEl.id = summaryId;
            }

            let textEl = summaryEl.querySelector('.userjs-parent-summary-text');
            if (!textEl) {
                textEl = document.createElement('span');
                textEl.className = 'userjs-parent-summary-text';
                summaryEl.textContent = '';
                summaryEl.appendChild(textEl);
            }

            syncIcon(summaryEl, 'userjs-parent-summary-icon', document.querySelector(parentIconSelector));

            if (summaryWrapper.previousElementSibling !== summaryEl) {
                summaryWrapper.before(summaryEl);
            }

            if (textEl.textContent !== summary) {
                textEl.textContent = summary;
                summaryEl.title = summary;
            }
        };

        onDomChange(inject);
        inject();
    }

    // Where: WORK_ITEM_VIEW, BOARD_MODAL (next to the breadcrumbs). When: always. What: copy button that puts "KEY: summary" and "PARENT-KEY: parent summary" on the clipboard.
    // The summary is read from the work item heading.
    // Verify: click #userjs-copy-ticket-button next to the breadcrumbs and paste to confirm the ticket key/summary (and parent key/summary when present) are copied.
    function addCopyTicketButton() {
        const buttonId = 'userjs-copy-ticket-button';
        const breadcrumbsSelector = '[data-component-selector="breadcrumbs-wrapper"]';
        const parentSelector = '[data-testid="issue-field-parent.ui.view-link"]';

        const inject = () => {
            const breadcrumbs = document.querySelector(breadcrumbsSelector);
            if (!breadcrumbs) {
                return;
            }

            let button = document.getElementById(buttonId);

            if (!button) {
                button = document.createElement('button');
                button.id = buttonId;
                button.type = 'button';
                button.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M2 2.5A1.5 1.5 0 0 1 3.5 1h6A1.5 1.5 0 0 1 11 2.5V4H9.5V2.5h-6v8H5V12H3.5A1.5 1.5 0 0 1 2 10.5v-8z"/><path fill="currentColor" d="M5.5 4A1.5 1.5 0 0 0 4 5.5v8A1.5 1.5 0 0 0 5.5 15h6a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 11.5 4h-6zm0 1.5h6v8h-6v-8z"/></svg>';
                button.title = 'Copy ticket and parent';
                button.setAttribute('aria-label', 'Copy ticket and parent');
                button.addEventListener('click', () => {
                    const text = buildClipboardText();
                    if (!text) {
                        return;
                    }
                    copyText(text);
                });
            }

            if (breadcrumbs.nextElementSibling !== button) {
                breadcrumbs.after(button);
            }
        }

        const buildClipboardText = () => {
            const key = getIssueKey();
            const summary = getIssueSummary();
            const parent = getParentTicket();
            const lines = [key + ': ' + summary];
            if (parent.key) {
                lines.push(parent.key + ': ' + parent.summary);
            }
            return lines.join('\n');
        }

        const getIssueKey = () => {
            const keyLink = document.querySelector('[data-testid="issue.views.issue-base.foundation.breadcrumbs.current-issue.item"]');
            if (keyLink && keyLink.textContent.trim()) {
                return keyLink.textContent.trim();
            }

            const fromUrl = page.location.pathname.match(/\/browse\/([A-Z][A-Z0-9]+-\d+)/);
            return fromUrl ? fromUrl[1] : '';
        }

        const getIssueSummary = () => {
            const heading = document.querySelector('[data-testid="work.item.summary.heading"], [data-testid="issue.views.issue-base.foundation.summary.heading"]');
            return heading ? heading.textContent.trim() : '';
        }

        const getParentTicket = () => {
            const parentLink = document.querySelector(parentSelector);
            const text = parentLink ? parentLink.textContent.trim() : '';
            const match = text.match(/^([A-Z][A-Z0-9]+-\d+)\s+([\s\S]*)$/);
            if (!match) {
                return { key: '', summary: '' };
            }

            return { key: match[1], summary: match[2].trim() };
        }

        const copyText = (text) => {
            if (page.navigator.clipboard && page.navigator.clipboard.writeText) {
                return page.navigator.clipboard.writeText(text);
            }

            return Promise.reject(new Error('copy failed'));
        }

        onDomChange(inject);
        inject();
    }

    // Where: TRANSITION_POPUP, CREATE_DIALOG. When: after submitting with a missing required field. What: marks the field named in Jira's validation banner.
    // Jira prints the missing field in a banner and leaves the control unmarked.
    // Transition: "Field Fix versions is required."
    // Create: "Discovery Phase" and "Discovery Activity" are both required.
    // Verify: open a transition popup or Create dialog, submit with a required field empty, and confirm the missing field row/label is highlighted.
    function highlightValidationFields() {
        const errorClass = 'userjs-validation-error';
        const containerSelector = 'form, [role="dialog"]';
        const messageSelector = '[data-testid*="section-messages"][data-testid*="error"]:not([data-testid*="--"])';
        const fieldSelector = '[data-testid*="field-renderer.field."]:not([data-testid$="--label"]), [data-testid*="form-field"]:not([data-testid$="--label"])';
        const fieldNamePattern = /(?:^|[\n.])\s*(?:Field\s+)?["']?(.+?)["']?\s+is required/gi;
        const quotedNamePattern = /["']([^"']+)["']/g;

        const normalize = (value) => value
            .replace(/\*/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();

        const fieldNamesFrom = (text) => {
            const names = [];
            fieldNamePattern.lastIndex = 0;
            let match = fieldNamePattern.exec(text);
            while (match) {
                names.push(normalize(match[1]));
                match = fieldNamePattern.exec(text);
            }

            if (/required/i.test(text)) {
                quotedNamePattern.lastIndex = 0;
                match = quotedNamePattern.exec(text);
                while (match) {
                    names.push(normalize(match[1]));
                    match = quotedNamePattern.exec(text);
                }
            }

            return names;
        };

        const apply = () => {
            // Banners appear only inside a form or dialog, so the rest of the page is not searched.
            const containers = [...document.querySelectorAll(containerSelector)]
                .filter((container) => !container.parentElement || !container.parentElement.closest(containerSelector));
            if (!containers.length) {
                return;
            }

            const marked = new Set();
            const banners = containers.flatMap((container) => [...container.querySelectorAll(messageSelector)]);

            banners.forEach((banner) => {
                const names = new Set(fieldNamesFrom(banner.textContent || ''));
                if (!names.size) {
                    return;
                }

                const root = banner.closest('form') || banner.closest('[role="dialog"]') || document;
                root.querySelectorAll('label').forEach((label) => {
                    if (!names.has(normalize(label.textContent || ''))) {
                        return;
                    }

                    const field = label.closest(fieldSelector);
                    if (field) {
                        marked.add(field);
                    }
                });
            });

            [...marked].forEach((field) => {
                [...marked].forEach((other) => {
                    if (other !== field && field.contains(other)) {
                        marked.delete(field);
                    }
                });
            });

            marked.forEach((field) => field.classList.add(errorClass));
            document.querySelectorAll('.' + errorClass).forEach((field) => {
                if (!marked.has(field)) {
                    field.classList.remove(errorClass);
                }
            });
        };

        onDomChange(apply);
        apply();
    }

    // Where: DEV_DETAILS_MODAL (Commits tab). When: DevDetailsDialog data is loaded (on modal open) or a Files button is clicked. What: adds a Reviews column to each commit row.
    // The commits table omits reviews. DevDetailsDialog already returns them on each commit.
    // Verify: open DEV_DETAILS_MODAL on a work item with commits and Crucible reviews, confirm the "Reviews" column header and review key/status badges render for each commit row.
    function addCommitReviewsColumn() {
        const tableSelector = '[data-testid="development-details.main.commits-tab.repositories.commits-table"] table';
        const reviewsByIssueId = new Map();
        const issueIdByKey = new Map();
        const attemptsByKey = new Map();
        const maxCachedIssues = 50;
        let inflightKey = '';
        let scheduled = false;

        // Maps keep insertion order, so re-adding an entry makes it the newest one.
        const touch = (map, key, value) => {
            map.delete(key);
            map.set(key, value);
        };

        // Both maps are cleared together, otherwise the attempt limit could block a dropped issue from loading again.
        const forgetKey = (key) => {
            issueIdByKey.delete(key);
            attemptsByKey.delete(key);
        };

        const trimCaches = () => {
            while (reviewsByIssueId.size > maxCachedIssues) {
                const oldestId = reviewsByIssueId.keys().next().value;
                reviewsByIssueId.delete(oldestId);
                [...issueIdByKey].forEach(([key, issueId]) => {
                    if (issueId === oldestId) {
                        forgetKey(key);
                    }
                });
            }
            while (attemptsByKey.size > maxCachedIssues) {
                forgetKey(attemptsByKey.keys().next().value);
            }
        };

        const asList = (value) => {
            if (!value) {
                return [];
            }
            if (Array.isArray(value)) {
                return value;
            }
            if (Array.isArray(value.nodes)) {
                return value.nodes;
            }
            if (Array.isArray(value.edges)) {
                return value.edges.map((edge) => edge && edge.node).filter(Boolean);
            }
            return [value];
        };

        const commitsFrom = (data) => {
            const details = data
                && data.data
                && data.data.developmentInformation
                && data.data.developmentInformation.details;
            if (!details) {
                return null;
            }

            const commits = [];
            (details.instanceTypes || []).forEach((instance) => {
                asList(instance && instance.repository).forEach((repository) => {
                    asList(repository && repository.commits).forEach((commit) => {
                        if (commit && commit.displayId) {
                            commits.push(commit);
                        }
                    });
                });
            });
            return commits;
        };

        const rememberIssue = (issueId, commits) => {
            if (!issueId || !commits) {
                return;
            }

            const reviews = reviewsByIssueId.get(issueId) || new Map();
            touch(reviewsByIssueId, issueId, reviews);
            trimCaches();

            commits.forEach((commit) => {
                const displayId = String(commit.displayId);
                const next = (reviews.get(displayId) || []).slice();
                asList(commit.reviews).forEach((review) => {
                    if (!review || !review.id) {
                        return;
                    }

                    const existing = next.find((item) => item.id === review.id);
                    if (existing) {
                        existing.state = review.state || existing.state;
                        existing.url = review.url || existing.url;
                        return;
                    }

                    next.push({
                        id: String(review.id),
                        url: review.url || '',
                        state: review.state || ''
                    });
                });
                reviews.set(displayId, next);
            });
        };

        const issueIdFromBody = (body) => {
            if (!body || body.indexOf('DevDetailsDialog') === -1) {
                return '';
            }

            try {
                const payload = JSON.parse(body);
                const issueId = payload && payload.variables && payload.variables.issueId;
                return issueId ? String(issueId) : '';
            } catch (error) {
                return '';
            }
        };

        const captureResponse = (bodyText, responseText) => {
            const issueId = issueIdFromBody(bodyText);
            if (!issueId || !responseText) {
                return;
            }

            try {
                const commits = commitsFrom(JSON.parse(responseText));
                if (!commits) {
                    return;
                }
                rememberIssue(issueId, commits);
                schedule();
            } catch (error) {}
        };

        const isDevDetails = (url, body) => {
            return String(url || '').indexOf('operation=DevDetailsDialog') !== -1
                || (typeof body === 'string' && body.indexOf('DevDetailsDialog') !== -1);
        };

        if (typeof page.fetch === 'function' && !page.fetch.__userjsDevDetails) {
            const originalFetch = page.fetch;
            const patchedFetch = function(input, init) {
                const responsePromise = originalFetch.apply(this, arguments);
                try {
                    const url = typeof input === 'string' ? input : (input && input.url) || '';
                    const body = init && typeof init.body === 'string' ? init.body : '';
                    if (isDevDetails(url, body)) {
                        responsePromise.then((response) => {
                            response.clone().text().then((responseText) => {
                                captureResponse(body, responseText);
                            }).catch(() => {});
                        }).catch(() => {});
                    }
                } catch (error) {}
                return responsePromise;
            };
            patchedFetch.__userjsDevDetails = true;
            page.fetch = patchedFetch;
        }

        if (page.XMLHttpRequest.prototype.send && !page.XMLHttpRequest.prototype.send.__userjsDevDetails) {
            const originalOpen = page.XMLHttpRequest.prototype.open;
            const originalSend = page.XMLHttpRequest.prototype.send;
            const patchedOpen = function(method, url) {
                this.__userjsUrl = url;
                return originalOpen.apply(this, arguments);
            };
            if (originalOpen.__userjsBlockRgstr) {
                patchedOpen.__userjsBlockRgstr = true;
            }
            patchedOpen.__userjsDevDetails = true;
            page.XMLHttpRequest.prototype.open = patchedOpen;
            const patchedSend = function(body) {
                if (isDevDetails(this.__userjsUrl, body)) {
                    this.addEventListener('load', function() {
                        captureResponse(typeof body === 'string' ? body : '', this.responseText);
                    }, { once: true });
                }
                return originalSend.apply(this, arguments);
            };
            patchedSend.__userjsDevDetails = true;
            page.XMLHttpRequest.prototype.send = patchedSend;
        }

        const getIssueKey = () => {
            const title = document.querySelector('[data-testid="development-details.main.details-header.development-details-header-title"]');
            const fromTitle = title && title.textContent.match(/([A-Z][A-Z0-9]+-\d+)/);
            if (fromTitle) {
                return fromTitle[1];
            }

            const fromUrl = page.location.pathname.match(/\/browse\/([A-Z][A-Z0-9]+-\d+)/);
            if (fromUrl) {
                return fromUrl[1];
            }

            const selected = new URLSearchParams(page.location.search).get('selectedIssue');
            if (selected && /^[A-Z][A-Z0-9]+-\d+$/.test(selected)) {
                return selected;
            }

            const keyLink = document.querySelector('[data-testid="issue.views.issue-base.foundation.breadcrumbs.current-issue.item"]');
            return keyLink ? keyLink.textContent.trim() : '';
        };

        const commitDisplayId = (row) => {
            const link = [...row.querySelectorAll('a')].find((anchor) => /^\d+$/.test(anchor.textContent.trim()));
            return link ? link.textContent.trim() : '';
        };

        const renderReviews = (reviews) => {
            const list = document.createElement('div');
            list.className = 'userjs-commit-reviews';
            reviews.slice().sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).forEach((review) => {
                const item = document.createElement('div');
                item.className = 'userjs-commit-review';

                if (review.url) {
                    const link = document.createElement('a');
                    link.href = review.url;
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                    link.textContent = review.id;
                    item.appendChild(link);
                } else {
                    const name = document.createElement('span');
                    name.textContent = review.id;
                    item.appendChild(name);
                }

                if (review.state) {
                    const status = document.createElement('span');
                    status.className = 'userjs-commit-review-status';
                    status.dataset.state = String(review.state).toUpperCase();
                    status.textContent = review.state;
                    item.appendChild(status);
                }

                list.appendChild(item);
            });
            return list;
        };

        // Fixed px widths fit the content of each column. An empty entry leaves Message
        // unset so it takes all the remaining width. Order: Author, Commit, Message, Date, Files, Reviews, Action.
        const columnWidths = ['34px', '110px', '', '110px', '50px', '180px', '100px'];

        const applyColumnWidths = (row) => {
            [...row.children].forEach((cell, index) => {
                const width = columnWidths[index];
                if (width && cell.style.getPropertyValue('--local-dynamic-table-width') !== width) {
                    cell.style.setProperty('--local-dynamic-table-width', width);
                }
            });
        };

        const reviewsRoot = (node) => node && node.closest('[data-testid="development-details.main.commits-tab.repositories.commits-table"]');

        // Jira rebuilds these rows when files are shown or hidden. An extra cell during that
        // update shifts every column, so the injected cells have to be gone before the click runs.
        const restoreForJira = (root) => {
            if (!root) {
                return;
            }

            root.querySelectorAll('[data-userjs-colspan]').forEach((cell) => {
                cell.colSpan = Number(cell.dataset.userjsColspan) || cell.colSpan;
                delete cell.dataset.userjsColspan;
            });
            root.querySelectorAll('[data-userjs="commit-reviews"], [data-userjs="commit-reviews-header"]').forEach((cell) => {
                cell.remove();
            });
        };

        const paintTable = (table, reviews) => {
            const headerRow = table.querySelector('thead tr') || table.querySelector('tr');
            const actionHeader = headerRow && [...headerRow.children].find((cell) => cell.dataset.userjs !== 'commit-reviews-header' && cell.textContent.trim() === 'Action');
            if (actionHeader && !headerRow.querySelector('[data-userjs="commit-reviews-header"]')) {
                const header = document.createElement('th');
                header.dataset.userjs = 'commit-reviews-header';
                header.className = actionHeader.className;
                header.style.cssText = actionHeader.style.cssText;
                header.textContent = 'Reviews';
                actionHeader.before(header);
            }

            const columnCount = headerRow ? headerRow.children.length : 0;

            [...table.tBodies].forEach((tbody) => {
                [...tbody.rows].forEach((row) => {
                    if (row.querySelector('th')) {
                        return;
                    }

                    const spanned = row.cells.length === 1 && row.cells[0].colSpan > 1 ? row.cells[0] : null;
                    if (spanned) {
                        if (!spanned.dataset.userjsColspan) {
                            spanned.dataset.userjsColspan = String(spanned.colSpan);
                        }
                        if (columnCount && spanned.colSpan !== columnCount) {
                            spanned.colSpan = columnCount;
                        }
                        return;
                    }

                    const displayId = commitDisplayId(row);
                    if (!displayId) {
                        return;
                    }

                    row.classList.add('userjs-commit-row');

                    const list = reviews.get(displayId) || [];
                    const signature = list.map((review) => review.id + ':' + review.state).join('|');
                    let cell = row.querySelector('[data-userjs="commit-reviews"]');
                    if (!cell || cell.dataset.userjsSignature !== signature) {
                        const actionCell = [...row.children].find((child) => child.textContent.trim() === 'Create review') || row.lastElementChild;
                        if (!cell) {
                            cell = document.createElement('td');
                            cell.dataset.userjs = 'commit-reviews';
                            if (actionCell) {
                                cell.className = actionCell.className;
                                cell.style.cssText = actionCell.style.cssText;
                                actionCell.before(cell);
                            } else {
                                row.appendChild(cell);
                            }
                        }

                        cell.dataset.userjsSignature = signature;
                        cell.replaceChildren(renderReviews(list));
                    }

                    if (row.children.length === columnWidths.length) {
                        applyColumnWidths(row);
                    }
                });
            });

            if (headerRow && headerRow.children.length === columnWidths.length) {
                applyColumnWidths(headerRow);
            }
        };

        const fetchDetails = (issueId) => {
            return page.fetch('/jsw2/graphql?operation=DevDetailsDialog', {
                method: 'POST',
                credentials: 'include',
                headers: {
                    'accept': 'application/json',
                    'content-type': 'application/json',
                    'x-atlassian-capability': 'ISSUE_VIEW--other'
                },
                body: JSON.stringify({
                    operationName: 'DevDetailsDialog',
                    query: 'query DevDetailsDialog($issueId: ID!) { developmentInformation: jira_developmentInformation(issueId: $issueId) { details { instanceTypes { repository { commits { displayId reviews { id url state } } } } } } }',
                    variables: { issueId: issueId }
                })
            }).then((response) => {
                if (!response.ok) {
                    throw new Error('development details failed');
                }
                return response.json();
            });
        };

        const ensureLoaded = (key) => {
            if (!key || inflightKey === key || (attemptsByKey.get(key) || 0) >= 2) {
                return;
            }

            const knownIssueId = issueIdByKey.get(key);
            if (knownIssueId && reviewsByIssueId.has(knownIssueId)) {
                return;
            }

            inflightKey = key;
            touch(attemptsByKey, key, (attemptsByKey.get(key) || 0) + 1);
            trimCaches();

            const issueIdPromise = knownIssueId
                ? Promise.resolve(knownIssueId)
                : page.fetch('/rest/api/3/issue/' + encodeURIComponent(key) + '?fields=summary', { credentials: 'include' })
                    .then((response) => {
                        if (!response.ok) {
                            throw new Error('issue lookup failed');
                        }
                        return response.json();
                    })
                    .then((issue) => {
                        const issueId = issue && issue.id ? String(issue.id) : '';
                        if (!issueId) {
                            throw new Error('issue id missing');
                        }
                        issueIdByKey.set(key, issueId);
                        return issueId;
                    });

            issueIdPromise.then((issueId) => {
                if (reviewsByIssueId.has(issueId)) {
                    return null;
                }
                return fetchDetails(issueId).then((data) => {
                    const commits = commitsFrom(data);
                    if (!commits) {
                        throw new Error('development details missing');
                    }
                    rememberIssue(issueId, commits);
                });
            }).then(() => {
                schedule();
            }).catch(() => {}).finally(() => {
                if (inflightKey === key) {
                    inflightKey = '';
                }
            });
        };

        const paint = () => {
            scheduled = false;
            const tables = [...document.querySelectorAll(tableSelector)];
            if (!tables.length) {
                return;
            }

            const key = getIssueKey();
            const issueId = issueIdByKey.get(key);
            const reviews = issueId && reviewsByIssueId.get(issueId);
            if (!reviews) {
                ensureLoaded(key);
                return;
            }

            touch(reviewsByIssueId, issueId, reviews);
            tables.forEach((table) => paintTable(table, reviews));
        };

        const schedule = () => {
            if (scheduled) {
                return;
            }
            scheduled = true;
            requestAnimationFrame(paint);
        };

        document.addEventListener('click', (event) => {
            const button = event.target.closest('button');
            const label = button ? button.textContent.replace(/\s+/g, ' ').trim() : '';
            if (!button || !/files?$/i.test(label)) {
                return;
            }
            restoreForJira(reviewsRoot(button));
        }, true);

        onDomChange(paint);
        schedule();
    }

    // Where: WORK_ITEM_VIEW, BOARD_MODAL (Hide fields popover). When: a checkbox is checked (state saved with GM_setValue). What: list of hide rules, grouped by where they appear.
    // Hide rules from jira-cloud-menu.user.js. Each checkbox adds its rule.
    function getHideFieldGroups() {
        const issueField = (id, label, fieldKey) => {
            const fieldSelector = '[data-testid^="work-item-field."][data-testid*=".'
                + fieldKey
                + '."][data-testid$="-field"]';
            return {
                id: id,
                label: label,
                fieldSelector: fieldSelector
            };
        };

        return [{
            label: 'Primary fields',
            items: [
                // Where: WORK_ITEM_VIEW, BOARD_MODAL (Key details and Details panel). When: checkbox checked. What: hides the primary field, matched by its customfield id.
                issueField('status-comments', 'Status Comments', 'customfield_10777'),
                issueField('notes', 'Notes', 'customfield_10858'),
                issueField('workarounds', 'Workarounds', 'customfield_10776'),
                issueField('reason-for-escalation', 'Reason for escalation across company', 'customfield_10392'),
                issueField('qsm-qpsm-key', 'QSM / QPSM Key', 'customfield_11312'),
                issueField('closed-remedial-actions', 'Closed Remedial Actions', 'customfield_10431'),
                issueField('recurrence-count', 'Recurrence Count', 'customfield_10430'),
                issueField('event-date-validation', 'Event Date Validation', 'customfield_10429'),
                issueField('customer-resolution', 'Customer Resolution', 'customfield_11388')
            ]
        }, {
            label: 'Details fields',
            items: [
                // Where: WORK_ITEM_VIEW, BOARD_MODAL (Details panel, right sidebar). When: checkbox checked. What: hides the Details field, matched by its field key.
                issueField('detail-assignee', 'Assignee', 'assignee'),
                issueField('detail-reporter', 'Reporter', 'reporter'),
                issueField('detail-labels', 'Labels', 'labels.labels'),
                issueField('detail-original-estimate', 'Original estimate', 'timeoriginalestimate'),
                issueField('detail-time-tracking', 'Time tracking', 'timetracking'),
                issueField('detail-components', 'Components', 'components'),
                issueField('detail-sprint', 'Sprint', 'customfield_10021'),
                issueField('detail-team', 'Team', 'customfield_10001'),
                issueField('detail-scrum-team', 'Scrum Team', 'customfield_10809'),
                issueField('detail-parent', 'Parent', 'parent'),
                issueField('detail-severity', 'Severity', 'customfield_10390'),
                issueField('detail-priority', 'Priority', 'priority'),
                issueField('detail-story-points', 'Story Points', 'customfield_10023'),
                issueField('detail-fix-versions', 'Fix versions', 'fixVersions'),
                issueField('detail-qad-project-id', 'QAD Project ID', 'customfield_10790'),
                issueField('detail-sub-components', 'Sub Components', 'customfield_11027'),
                issueField('detail-complexity', 'Complexity', 'customfield_10871'),
                issueField('detail-discovery-phase', 'Discovery Phase', 'customfield_10822'),
                issueField('detail-discovery-activity', 'Discovery Activity', 'customfield_10785'),
                issueField('detail-doc-impact', 'Doc Impact', 'customfield_10416'),
                issueField('detail-target-date', 'Target Date', 'customfield_10798'),
                issueField('detail-name', 'Name', 'customfield_11073'),
                issueField('detail-target-end', 'Target end', 'customfield_10029'),
                issueField('detail-target-start', 'Target start', 'customfield_10028'),
                issueField('detail-product-line', 'Product Line', 'customfield_10796'),
                issueField('detail-product', 'Product', 'customfield_10778'),
                issueField('detail-product-version', 'Product Version', 'customfield_10775'),
                issueField('detail-escalated', 'Escalated', 'customfield_10380'),
                issueField('detail-open-age', 'Open Age', 'customfield_10426'),
                issueField('detail-open-duration', 'Open Duration', 'customfield_11389'),
                issueField('detail-open-period', 'Open Period', 'customfield_11139'),
                issueField('detail-due-date', 'Due date', 'duedate'),
                issueField('detail-task-number', 'Task Number', 'customfield_10892'),
                issueField('detail-theme', 'Theme', 'customfield_10904'),
                issueField('detail-escalation-date', 'Escalation Date', 'customfield_10422'),
                issueField('detail-escalation-type', 'Escalation Type', 'customfield_10372'),
                issueField('detail-aha-url', 'Aha! URL', 'customfield_10863'),
                issueField('detail-reason-for-hold', 'Reason for Hold', 'customfield_11138'),
                issueField('detail-customer-name', 'Customer Name', 'customfield_11044'),
                issueField('detail-customers', 'Customer(s)', 'customfield_10417'),
                issueField('detail-sprint-rank', 'Sprint Rank', 'customfield_10427'),
                issueField('detail-severity-of-risk', 'Severity of Risk', 'customfield_10428'),
                issueField('detail-queued-date', 'Queued Date', 'customfield_11391'),
                issueField('detail-fixed-date', 'Fixed Date', 'customfield_11390')
            ]
        }, {
            label: 'Side panel fields',
            items: [{
                // Where: WORK_ITEM_VIEW, BOARD_MODAL (Development panel, right sidebar). When: checkbox checked. What: hides the "Connect development tools" item.
                id: 'connect-dev-tools',
                label: 'Connect development tools',
                css: '[data-vc="development-context-panel-body"] [data-testid="summary-development-field.ui.summary.connect-dev-tools-summary-item.summary-item"]{display:none}'
            }, {
                // Where: WORK_ITEM_VIEW, BOARD_MODAL (Development panel, right sidebar). When: checkbox checked. What: hides the "Open in coding tool" item.
                id: 'open-in-coding-tool',
                label: 'Open in coding tool',
                css: '[data-vc="development-context-panel-body"] [data-testid="development-summary-development-field.ui.summary.deeplink-summary-item.summary-item"]{display:none}'
            }]
        }, {
            label: 'Primary Panels',
            items: [{
                // Where: WORK_ITEM_VIEW, BOARD_MODAL (Zephyr panel under Key details). When: checkbox checked. What: hides the Zephyr test panel.
                id: 'zephyr',
                label: 'Zephyr',
                css: 'div:has(> [data-testid="issue-view-ecosystem.forge.issue-panel"]){display:none}'
            }]
        }, {
            label: 'Side panels',
            items: [{
                // Where: WORK_ITEM_VIEW, BOARD_MODAL (right sidebar). When: checkbox checked. What: hides the Details section (fields list).
                id: 'details',
                label: 'Details',
                css: '[data-testid="work-item-layout.layout-sidebar.reorder-section.details"]{display:none !important}'
            }, {
                // Where: WORK_ITEM_VIEW, BOARD_MODAL (right sidebar). When: checkbox checked. What: hides the Development section (branches, commits, builds).
                id: 'development',
                label: 'Development',
                css: '[data-testid="work-item-layout.layout-sidebar.reorder-section.dev"]{display:none !important}'
            }, {
                // Where: WORK_ITEM_VIEW, BOARD_MODAL (right sidebar). When: checkbox checked. What: hides the Automation section.
                id: 'automation',
                label: 'Automation',
                css: '[data-testid="work-item-layout.layout-sidebar.reorder-section.automation"]{display:none !important}'
            }, {
                // Where: WORK_ITEM_VIEW, BOARD_MODAL (right sidebar). When: checkbox checked. What: hides the entire Apps section (including Out Of Office and Structure).
                id: 'apps',
                label: 'Apps',
                css: '[data-testid="work-item-layout.layout-sidebar.reorder-section.apps"]{display:none !important}'
            }, {
                // Where: WORK_ITEM_VIEW, BOARD_MODAL (Apps section, right sidebar). When: checkbox checked. What: hides the Out Of Office app panel.
                id: 'out-of-office',
                label: 'Out Of Office',
                css: '[data-testid^="issue-view-layout-group.common.ui.collapsible-group-factory.context-group-"][data-testid$="static/out-of-office-issue-context"]{display:none !important}'
            }, {
                // Where: WORK_ITEM_VIEW, BOARD_MODAL (Apps section, right sidebar). When: checkbox checked. What: hides the Structure (OKR) app panel.
                id: 'structure',
                label: 'Structure',
                css: '[data-testid^="issue-view-layout-group.common.ui.collapsible-group-factory.context-group-"][data-testid$="static/okr-issue-context"]{display:none !important}'
            }]
        }];
    }

    function hiddenFieldsState(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            return null;
        }
        return value;
    }

    function readHiddenFields() {
        try {
            const stored = GM_getValue(HIDDEN_FIELDS_KEY, null);
            const state = hiddenFieldsState(stored);
            if (state) {
                return state;
            }
            if (stored !== null) {
                return {};
            }

            const legacyRaw = page.localStorage.getItem(HIDDEN_FIELDS_KEY);
            if (!legacyRaw) {
                return {};
            }
            const legacy = hiddenFieldsState(JSON.parse(legacyRaw));
            if (!legacy) {
                return {};
            }
            writeHiddenFields(legacy);
            try {
                page.localStorage.removeItem(HIDDEN_FIELDS_KEY);
            } catch (error) {}
            return legacy;
        } catch (error) {
            return {};
        }
    }

    function writeHiddenFields(state) {
        GM_setValue(HIDDEN_FIELDS_KEY, Object.assign({}, state));
    }

    function applyHideFieldStyles() {
        const checked = readHiddenFields();
        const items = getHideFieldGroups().reduce((all, group) => all.concat(group.items), [])
            .filter((item) => checked[item.id]);
        const rules = items.filter((item) => item.css).map((item) => item.css);

        // All hidden fields share one rule, so the browser evaluates a single :has() instead of one per field.
        const fields = items.filter((item) => item.fieldSelector).map((item) => item.fieldSelector).join(',');
        if (fields) {
            rules.push(fields + ',[data-testid^="work-item-dynamic-field-mapper."] > div:has(' + fields + '){display:none}');
        }

        setStyle('userjs-hide-fields', rules.join('\n'));
    }

    // Where: WORK_ITEM_VIEW, BOARD_MODAL (header toolbar, after the Agents button). When: always; re-checked on every DOM change. What: adds the Hide fields eye button and its popover.
    // Anchored after the last visible toolbar button (usually Agents), with fallbacks to older toolbar selectors.
    // Verify: confirm #userjs-hide-fields-button appears after Agents, opens the popover on click, hides/restores checked fields immediately, and persists state across reloads.
    function addHideFieldsButton() {
        const triggerSelector = '[data-testid="work-item-agents-button.button"], [data-testid="work-item-layout.layout-header.content-panel-quick-action--trigger"], [data-testid="issue-view-foundation.quick-add.quick-add-items-compact.apps-button-dropdown--trigger"]';
        const buttonId = 'userjs-hide-fields-button';
        const panelId = 'userjs-hide-fields-panel';

        const positionPanel = (button, panel) => {
            panel.hidden = false;
            panel.style.visibility = 'hidden';
            const rect = button.getBoundingClientRect();
            const margin = 8;
            const width = panel.offsetWidth;
            const height = panel.offsetHeight;
            let left = rect.left;
            if (left + width > page.innerWidth - margin) {
                left = Math.max(margin, page.innerWidth - width - margin);
            }
            let top = rect.bottom + 4;
            if (top + height > page.innerHeight - margin) {
                top = Math.max(margin, rect.top - height - 4);
            }
            panel.style.left = left + 'px';
            panel.style.top = top + 'px';
            panel.style.visibility = '';
        };

        const reposition = () => {
            const button = document.getElementById(buttonId);
            const panel = document.getElementById(panelId);
            if (!button || !panel || panel.hidden) {
                return;
            }
            positionPanel(button, panel);
        };

        const setOpen = (button, open) => {
            const panel = document.getElementById(panelId);
            if (!panel) {
                return;
            }
            button.setAttribute('aria-expanded', open ? 'true' : 'false');
            if (open) {
                positionPanel(button, panel);
                page.addEventListener('resize', reposition);
                page.addEventListener('scroll', reposition, true);
            } else {
                panel.hidden = true;
                page.removeEventListener('resize', reposition);
                page.removeEventListener('scroll', reposition, true);
            }
        };

        const ensurePanel = () => {
            let panel = document.getElementById(panelId);
            if (panel) {
                return panel;
            }

            panel = document.createElement('div');
            panel.id = panelId;
            panel.hidden = true;
            panel.setAttribute('aria-label', 'Hide fields');

            const checked = readHiddenFields();
            getHideFieldGroups().forEach((group) => {
                const title = document.createElement('div');
                title.className = 'userjs-hide-fields-group';
                title.textContent = group.label;
                panel.appendChild(title);

                group.items.forEach((item) => {
                    const label = document.createElement('label');
                    label.className = 'userjs-hide-fields-item';

                    const input = document.createElement('input');
                    input.type = 'checkbox';
                    input.checked = !!checked[item.id];
                    input.addEventListener('change', () => {
                        const state = readHiddenFields();
                        if (input.checked) {
                            state[item.id] = true;
                        } else {
                            delete state[item.id];
                        }
                        writeHiddenFields(state);
                        applyHideFieldStyles();
                    });

                    const text = document.createElement('span');
                    text.textContent = item.label;
                    label.appendChild(input);
                    label.appendChild(text);
                    panel.appendChild(label);
                });
            });

            document.body.appendChild(panel);
            return panel;
        };

        const createButton = () => {
            const button = document.createElement('button');
            button.id = buttonId;
            button.type = 'button';
            button.title = 'Hide fields';
            button.setAttribute('aria-label', 'Hide fields');
            button.setAttribute('aria-haspopup', 'true');
            button.setAttribute('aria-expanded', 'false');
            button.setAttribute('aria-controls', panelId);
            button.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M1.6 8S3.7 3.8 8 3.8 14.4 8 14.4 8 12.3 12.2 8 12.2 1.6 8 1.6 8zm6.4 2.1a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2z"/><path fill="currentColor" d="M2.1 1.4l.8-.8 11.6 11.6-.8.8z"/></svg>';
            button.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                ensurePanel();
                setOpen(button, button.getAttribute('aria-expanded') !== 'true');
            });
            return button;
        };

        // checkVisibility() needs only styles, while getClientRects() also forces a layout.
        const isVisible = (element) => typeof element.checkVisibility === 'function'
            ? element.checkVisibility()
            : element.getClientRects().length > 0;

        const inject = () => {
            const trigger = [...document.querySelectorAll(triggerSelector)].reverse().find(isVisible);
            if (!trigger) {
                return;
            }

            const anchor = trigger.parentElement && trigger.parentElement.getAttribute('role') === 'presentation'
                ? trigger.parentElement
                : trigger;

            let button = document.getElementById(buttonId);
            if (!button) {
                button = createButton();
            }

            if (anchor.nextElementSibling !== button) {
                anchor.after(button);
            }
        };

        document.addEventListener('click', (event) => {
            const panel = document.getElementById(panelId);
            const button = document.getElementById(buttonId);
            if (!panel || panel.hidden) {
                return;
            }
            if (panel.contains(event.target) || (button && button.contains(event.target))) {
                return;
            }
            if (button) {
                setOpen(button, false);
            } else {
                panel.hidden = true;
                page.removeEventListener('resize', reposition);
                page.removeEventListener('scroll', reposition, true);
            }
        });

        document.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') {
                return;
            }
            const button = document.getElementById(buttonId);
            const panel = document.getElementById(panelId);
            if (!panel || panel.hidden) {
                return;
            }
            if (button) {
                setOpen(button, false);
                button.focus();
            } else {
                panel.hidden = true;
                page.removeEventListener('resize', reposition);
                page.removeEventListener('scroll', reposition, true);
            }
        });

        onDomChange(inject);
        inject();
    }

    // Where: WORK_ITEM_VIEW, BOARD_MODAL (Description field). When: a ticket is opened with a truncated description. What: clicks "Show full description" once so the full description is visible initially while keeping the Show/Hide toggle functional.
    // Verify: open a work item with a long description (multiple paragraphs/images) and confirm the full description is expanded automatically without clicking "Show full description".
    function expandDescriptionInitially() {
        const toggleSelector = '[data-testid="description-field.description-truncation.toggle"]';
        const handled = new WeakSet();
        const attempts = new WeakMap();
        const maxClicks = 3;
        const clickRetryMs = 500;
        const maxChecks = 30;
        const hiddenRetryMs = 150;

        document.addEventListener('click', (event) => {
            if (!event.isTrusted) {
                return;
            }
            const toggle = event.target && event.target.closest && event.target.closest(toggleSelector);
            if (toggle) {
                handled.add(toggle);
            }
        }, true);

        const isCollapsed = (toggle) => {
            const expanded = toggle.getAttribute('aria-expanded');
            if (expanded !== null) {
                return expanded === 'false';
            }
            return /^show full description$/i.test(toggle.textContent.trim());
        };

        const tryExpand = (toggle) => {
            if (!toggle.isConnected || handled.has(toggle)) {
                return;
            }
            if (!isCollapsed(toggle)) {
                handled.add(toggle);
                return;
            }

            const state = attempts.get(toggle) || { checks: 0, clicks: 0 };
            attempts.set(toggle, state);
            if (state.checks >= maxChecks || state.clicks >= maxClicks) {
                handled.add(toggle);
                return;
            }
            state.checks++;

            // After a click, wait longer: a second click before Jira re-renders would collapse the description again.
            let delay = hiddenRetryMs;
            if (toggle.getClientRects().length) {
                state.clicks++;
                delay = clickRetryMs;
                toggle.click();
            }

            setTimeout(() => {
                if (!toggle.isConnected || handled.has(toggle)) {
                    return;
                }
                if (!isCollapsed(toggle)) {
                    handled.add(toggle);
                } else {
                    tryExpand(toggle);
                }
            }, delay);
        };

        const scan = () => {
            document.querySelectorAll(toggleSelector).forEach((toggle) => {
                if (!handled.has(toggle) && !attempts.has(toggle)) {
                    tryExpand(toggle);
                }
            });
        };

        onDomChange(scan);
        scan();
    }

    // Where: BACKLOG. When: the backlog is opened, once per backlog. What: scrolls the list by 1px and back, so Jira renders the work items it otherwise leaves blank until the first scroll.
    // Jira ignores a synthetic scroll event, so the position has to really change. Retried because Jira may attach its scroll listener after the first cards appear.
    // Verify: open BACKLOG and confirm sprint/backlog work items render immediately without needing to manually scroll the list.
    function renderBacklogInitially() {
        const scrollableSelector = '[data-testid="software-backlog.backlog-content.scrollable"]';
        const cardSelector = '[data-testid^="software-backlog.card-list.card.content-container."]';
        const maxAttempts = 10;
        const maxNudges = 3;
        const retryMs = 300;
        const handledPaths = new WeakMap();

        const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

        const nudge = async (scrollable, path) => {
            const countCards = () => scrollable.querySelectorAll(cardSelector).length;
            let count = countCards();

            let nudges = 0;

            // Waiting for Jira's own loading uses up attempts but not nudges.
            for (let attempt = 0; attempt < maxAttempts && nudges < maxNudges; attempt++) {
                await wait(retryMs);
                // A non-zero position means the user has already scrolled, so Jira has rendered the list.
                if (!scrollable.isConnected || page.location.pathname !== path || scrollable.scrollTop !== 0) {
                    return;
                }

                // Nudge only when the count is stable, so growth after it is not Jira's own initial loading.
                const previousCount = count;
                count = countCards();
                if (count !== previousCount) {
                    continue;
                }

                nudges++;
                scrollable.scrollTop = 1;
                await nextFrame();
                await nextFrame();
                // Keep the position if the user scrolled in the meantime.
                if (scrollable.scrollTop > 1) {
                    return;
                }
                scrollable.scrollTop = 0;

                await wait(retryMs);
                if (countCards() > count) {
                    return;
                }
            }
        };

        const scan = () => {
            const scrollable = document.querySelector(scrollableSelector);
            const path = page.location.pathname;
            if (!scrollable || handledPaths.get(scrollable) === path || !scrollable.querySelector(cardSelector)) {
                return;
            }
            handledPaths.set(scrollable, path);
            nudge(scrollable, path);
        };

        onDomChange(scan);
        scan();
    }

})();
