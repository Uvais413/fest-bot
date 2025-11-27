const express = require("express");
const axios = require("axios");
const Papa = require("papaparse");
const app = express();
app.use(express.json());

// --- 1. CONFIGURATION (ENTER YOUR META DATA HERE) ---
const TOKEN = "PASTE_YOUR_META_ACCESS_TOKEN_HERE"; // <--- REPLACE THIS
const PHONE_ID = "PASTE_YOUR_PHONE_NUMBER_ID_HERE"; // <--- REPLACE THIS
const VERIFY_TOKEN = "uvais_secure_token"; 

// --- YOUR GOOGLE SHEETS LINKS (ALREADY INSERTED) ---
const URL_STUDENTS = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTX5AdYiyLShvskKxUS6yvegcDrlOuNn9HaG4AiyHjryPaYprmlj71XiHtlzS47NgaAEiYBehBh_IDG/pub?gid=0&single=true&output=csv";
const URL_EVENTS = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTX5AdYiyLShvskKxUS6yvegcDrlOuNn9HaG4AiyHjryPaYprmlj71XiHtlzS47NgaAEiYBehBh_IDG/pub?gid=1604530360&single=true&output=csv";
const URL_SCORES = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTX5AdYiyLShvskKxUS6yvegcDrlOuNn9HaG4AiyHjryPaYprmlj71XiHtlzS47NgaAEiYBehBh_IDG/pub?gid=883415609&single=true&output=csv";

// --- HELPER FUNCTIONS ---
async function sendMessage(to, data) {
  try {
    await axios.post(
      `https://graph.facebook.com/v17.0/${PHONE_ID}/messages`,
      { messaging_product: "whatsapp", to: to, ...data },
      { headers: { Authorization: `Bearer ${TOKEN}` } }
    );
  } catch (error) {
    console.error("Error sending message:", error.response ? error.response.data : error.message);
  }
}

async function fetchData(url) {
  try {
    const response = await axios.get(url);
    return Papa.parse(response.data, { header: true, skipEmptyLines: true }).data;
  } catch (e) {
    console.error("Error fetching sheet:", e.message);
    return [];
  }
}

// --- VERIFICATION WEBHOOK ---
app.get("/webhook", (req, res) => {
  if (req.query["hub.verify_token"] === VERIFY_TOKEN) {
    res.send(req.query["hub.challenge"]);
  } else {
    res.sendStatus(403);
  }
});

// --- MAIN BOT LOGIC ---
app.post("/webhook", async (req, res) => {
  const message = req.body.entry?.[0]?.changes?.[0]?.value?.messages?.[0];

  if (message) {
    const from = message.from;
    const type = message.type;
    const bodyText = message.text?.body || "";

    // 1. ENTRY POINT: "HI" or MAIN MENU
    // We check if it's "Hi" OR if they clicked the 'Main Menu' button
    if ((type === "text") || (type === "interactive" && message.interactive.button_reply?.id === "main_menu")) {
      
      await sendMessage(from, {
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: "🎉 *Welcome to Arabic Fest Results!* \nSelect an option to view details:" },
          action: {
            buttons: [
              { type: "reply", reply: { id: "btn_student", title: "Search Student 🔍" } },
              { type: "reply", reply: { id: "btn_group", title: "Group Points 🏆" } },
              { type: "reply", reply: { id: "btn_event", title: "Event Results 📅" } }
            ]
          }
        }
      });
    }

    // 2. HANDLE BUTTON CLICKS
    if (type === "interactive") {
      const replyId = message.interactive.button_reply?.id || message.interactive.list_reply?.id;

      // --- OPTION A: SHOW STUDENT LIST (Split into Groups to fit API Limits) ---
      if (replyId === "btn_student") {
        const students = await fetchData(URL_STUDENTS);
        
        // Filter Group A and Group B
        const groupA = students.filter(s => s.Group && s.Group.includes("Group A")).map(s => ({
            id: `stu_${s.ID}`, title: s.Name, description: s.ID
        }));
        const groupB = students.filter(s => s.Group && s.Group.includes("Group B")).map(s => ({
            id: `stu_${s.ID}`, title: s.Name, description: s.ID
        }));

        await sendMessage(from, {
          type: "interactive",
          interactive: {
            type: "list",
            header: { type: "text", text: "Student Directory" },
            body: { text: "Select a student to view their marks." },
            footer: { text: "Select from the list" },
            action: {
              button: "Select Student",
              sections: [
                { title: "Group A", rows: groupA },
                { title: "Group B", rows: groupB }
              ]
            }
          }
        });
      }

      // --- OPTION B: INDIVIDUAL STUDENT RESULT ---
      if (replyId.startsWith("stu_")) {
        const studentId = replyId.split("_")[1];
        const scores = await fetchData(URL_SCORES);
        const events = await fetchData(URL_EVENTS);
        const students = await fetchData(URL_STUDENTS);
        
        const studentName = students.find(s => s.ID === studentId)?.Name || "Student";
        const studentScores = scores.filter(s => s.StudentID === studentId);
        
        let resultText = `👤 *Results for ${studentName}*\n`;
        let total = 0;
        
        if (studentScores.length === 0) {
            resultText += "\nNo marks entered yet.";
        } else {
            studentScores.forEach(score => {
                const eventName = events.find(e => e.EventID === score.EventID)?.EventName || "Event";
                resultText += `\n🔸 ${eventName}: *${score.Marks}*`;
                total += parseInt(score.Marks || 0);
            });
            resultText += `\n\n🎯 *Grand Total: ${total}*`;
        }

        // Add a "Back" button
        await sendMessage(from, {
            type: "interactive",
            interactive: {
                type: "button",
                body: { text: resultText },
                action: { buttons: [{ type: "reply", reply: { id: "main_menu", title: "⬅ Back to Menu" } }] }
            }
        });
      }

      // --- OPTION C: GROUP TOTALS ---
      if (replyId === "btn_group") {
        const students = await fetchData(URL_STUDENTS);
        const scores = await fetchData(URL_SCORES);
        
        // Helper to sum scores
        const calculateScore = (groupName) => {
            const ids = students.filter(s => s.Group && s.Group.includes(groupName)).map(s => s.ID);
            return scores
                .filter(s => ids.includes(s.StudentID))
                .reduce((sum, r) => sum + parseInt(r.Marks || 0), 0);
        };

        const scoreA = calculateScore("Group A");
        const scoreB = calculateScore("Group B");

        await sendMessage(from, { 
          type: "interactive",
          interactive: {
              type: "button",
              body: { text: `🏆 *Current Group Standings*\n\n🟦 Group A: *${scoreA}* Points\n🟥 Group B: *${scoreB}* Points` },
              action: { buttons: [{ type: "reply", reply: { id: "main_menu", title: "⬅ Back to Menu" } }] }
          }
        });
      }
      
      // --- OPTION D: EVENT LIST ---
      if (replyId === "btn_event") {
         const events = await fetchData(URL_EVENTS);
         // Map events to list rows
         const rows = events.map(e => ({
            id: `evt_${e.EventID}`,
            title: e.EventName,
            description: e.Status === "Published" ? "✅ Results Out" : "⏳ Pending"
         }));

         await sendMessage(from, {
          type: "interactive",
          interactive: {
            type: "list",
            header: { type: "text", text: "Event List" },
            body: { text: "Select an event to check status/winners." },
            action: {
              button: "Open Events",
              sections: [{ title: "All Events", rows: rows }]
            }
          }
        });
      }

      // --- OPTION E: CHECK EVENT STATUS ---
      if (replyId.startsWith("evt_")) {
        const eventId = replyId.split("_")[1];
        const events = await fetchData(URL_EVENTS);
        const targetEvent = events.find(e => e.EventID === eventId);

        if (!targetEvent || targetEvent.Status !== "Published") {
             await sendMessage(from, { 
                 type: "text", 
                 text: { body: `⏳ The result for *${targetEvent?.EventName || 'this event'}* is not published yet.\n\nPlease wait and check later!` } 
             });
        } else {
             // If published, we could show the top scorer. 
             // For now, let's just confirm it's out.
             await sendMessage(from, { 
                 type: "text", 
                 text: { body: `✅ Result for *${targetEvent.EventName}* is Published!\n\nGo to "Search Student" to see individual marks, or "Group Points" for the total.` } 
             });
        }
      }
    }
  }
  res.sendStatus(200);
});

app.listen(3000, () => console.log("Bot is running on port 3000..."));