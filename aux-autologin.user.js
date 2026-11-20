// ==UserScript==
// @name        QAD login
// @namespace   clouderp
// @include     http://localhost:8080/qad-webshell/resources/login.jsp*
// @include     http*://vm*.qad.com:*/qad-central/resources/login.jsp*
// @include     http*://coli*.qad.com:*/qad-central/resources/login.jsp*
// @include     http*://*.qad.com:*/qad-central/resources/login.jsp*
// @include     http*://*.qad.com/clouderp/resources/login.jsp*
// @include     http*://*.qad.com:*/clouderp/resources/login.jsp*
// @version      0.2
// ==/UserScript==

(() => {
    'use strict';
    if (window.self != window.top) {
        return;
    }

    let standardLogin = document.getElementById('standardLogin');
    if (standardLogin) {
        standardLogin.click();
    }
    setTimeout(() => {
        let username = document.getElementById('username');
        let logInBtn = document.getElementById('logInBtn');
        if (username && logInBtn) {
            username.value = "mfg@qad.com";
            logInBtn.removeAttribute('disabled');
            logInBtn.click();
        }
    })

})();
