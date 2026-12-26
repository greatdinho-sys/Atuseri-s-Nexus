
const adminLoginForm = document.getElementById("adminLoginForm");
const loginMessage = document.getElementById("loginMessage");

adminLoginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = document.getElementById("adminEmail").value.trim();
    const password = document.getElementById("adminPassword").value;

    const submitButton = adminLoginForm.querySelector(
        'button[type="submit"]'
    );

    submitButton.disabled = true;
    submitButton.textContent = "Signing in...";
    loginMessage.textContent = "";

    try {
        const { data, error } = await supabaseClient.auth.signInWithPassword({
            email: email,
            password: password
        });

        if (error) {
            throw error;
        }

        if (data.user.id !== "989014d1-a958-4915-8652-d1637626e50a") {
            await supabaseClient.auth.signOut();
            throw new Error("You are not authorised to access this dashboard.");
        }

        loginMessage.style.color = "green";
        loginMessage.textContent = "Login successful!";

        window.location.href = "dashboard.html";

    } catch (error) {
        console.error("Admin login error:", error);

        loginMessage.style.color = "red";
        loginMessage.textContent = error.message;

    } finally {
        submitButton.disabled = false;
        submitButton.textContent = "Sign In";
    }
});
