// ==UserScript==
// @name         SS - myworkday
// @namespace    https://wd3.myworkday.com
// @version      2026-09-22
// @description  try to take over the world!
// @author       yvasyl@softserveinc.com
// @match        https://wd3.myworkday.com/softserve/d/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=myworkday.com
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    const DEFAULT_HOURS = '8';

    createStyles();
    observePopUpDialogs();

    function observePopUpDialogs() {
        const dialogObservers = new Map();
        const filledInputs = new WeakSet();

        const bodyObserver = new MutationObserver(() => {
            document.querySelectorAll('[data-automation-id="popUpDialog"]').forEach(dialog => {
                if (!dialogObservers.has(dialog)) {
                    dialogObservers.set(dialog, observeDialog(dialog, filledInputs));
                }
            });

            dialogObservers.forEach((observer, dialog) => {
                if (!dialog.isConnected) {
                    observer.disconnect();
                    dialogObservers.delete(dialog);
                }
            });
        });

        bodyObserver.observe(document.body, { childList: true, subtree: true });
    }

    function observeDialog(dialog, filledInputs) {
        const fillInputs = () => {
            dialog.querySelectorAll('div[data-metadata-id="56$299471"] input[data-automation-id="numericInput"]').forEach(input => {
                if (filledInputs.has(input) || !isEmptyOrZero(input.value)) {
                    return;
                }
                filledInputs.add(input);
                simulateUserInput(input, DEFAULT_HOURS);
            });
        };

        const observer = new MutationObserver(fillInputs);
        observer.observe(dialog, { childList: true, subtree: true });
        fillInputs();
        return observer;
    }

    function isEmptyOrZero(value) {
        const trimmed = (value || '').trim();
        return trimmed === '' || Number(trimmed.replace(',', '.')) === 0;
    }

    function simulateUserInput(input, value) {
        const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;

        input.focus();
        input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

        valueSetter.call(input, '');
        for (const char of value) {
            input.dispatchEvent(new KeyboardEvent('keydown', { key: char, bubbles: true }));
            input.dispatchEvent(new KeyboardEvent('keypress', { key: char, bubbles: true }));
            valueSetter.call(input, input.value + char);
            input.dispatchEvent(new InputEvent('input', { data: char, inputType: 'insertText', bubbles: true }));
            input.dispatchEvent(new KeyboardEvent('keyup', { key: char, bubbles: true }));
        }

        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.blur();
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    }

    function createStyles() {
        document.head.insertAdjacentHTML('beforeend', `<style id="userjs">

            [data-automation-id="helptext-body"] {
                display: none;
            }

            div .WBU.wd-popup {
                max-width: 1200px !important;
                min-width: 1000px !important;
            }

            .wd-popup {
               --userjs-width: 800px;

               width: var(--userjs-width);

               [role="dialog"] {
                   width: var(--userjs-width);
                   max-width: var(--userjs-width) !important;
               }

               .ReactVirtualized__Grid.ReactVirtualized__List {
                   width: calc(var(--userjs-width) - 1rem) !important;
               }

               .ReactVirtualized__Grid__innerScrollContainer {
                   max-width: calc(var(--userjs-width) - 1rem) !important;
               }

               .gwt-TextArea {
                   min-height: 160px;
               }
            }

            [data-automation-id="my-time-container"] {
                width: 1000px !important;
            }

            /* Notifications checkboxes size fix */
            .WH2T .WBYK .WOYK {
                height: 24px !important;
                width: 24px !important;
            }

            /* Highlight today in calendar */
            [data-automation-id*="calendarDateCell-"]:has([data-automation-id="dateTextLabel"]),
            [data-automation-id*="calendarDateCell-"][aria-label*="Today"] {
                box-shadow: inset 6px 6px 3px #00cfff42;
            }

        </style>`);
    }

})();
