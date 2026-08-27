/**
 * Minimal script for the unauthenticated (basic layout) pages: login,
 * password reset, two-factor, and error pages.
 *
 * Signed-out visitors never touch the tables, pickers, modals, or select
 * widgets the main all.js bundle carries, so these pages load this file
 * instead and keep the app bundle off the entry page's critical path. Keep
 * this dependency-free: no jQuery, no plugins.
 */
(function () {
    'use strict';

    // Password-reveal eye. Mirrors the .toggle-password behavior in
    // snipeit.js: data-toggle is a CSS selector (possibly matching several
    // inputs), every matched input flips type together, and every eye
    // sharing the same data-toggle string swaps its icon in sync.
    document.addEventListener('click', function (event) {
        var eye = event.target.closest('.toggle-password');
        if (! eye) {
            return;
        }
        var toggleTarget = eye.getAttribute('data-toggle');
        var inputs = document.querySelectorAll(toggleTarget);
        if (inputs.length === 0) {
            return;
        }
        var reveal = inputs[0].type === 'password';
        inputs.forEach(function (input) {
            input.type = reveal ? 'text' : 'password';
        });
        document.querySelectorAll('.toggle-password[data-toggle="' + toggleTarget + '"]').forEach(function (icon) {
            icon.classList.toggle('fa-eye', ! reveal);
            icon.classList.toggle('fa-eye-slash', reveal);
        });
    });

    // Dismissible alerts (the close button on login error/success
    // notifications) normally rely on Bootstrap's alert plugin.
    document.addEventListener('click', function (event) {
        var button = event.target.closest('[data-dismiss="alert"]');
        if (! button) {
            return;
        }
        var alert = button.closest('.alert');
        if (alert) {
            alert.parentNode.removeChild(alert);
        }
    });
})();
