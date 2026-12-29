/* StayFlow Expenses loader: Create Expense form only. */
(function () {
'use strict';
var root=document.getElementById('sf-financial');
if(!root||root.dataset.expensesLoaderStarted==='1')return;
root.dataset.expensesLoaderStarted='1';
var rawBase='https://raw.githubusercontent.com/greathazem1997-ops/stayflow-assets/main/';
var coreUrl='https://raw.githack.com/greathazem1997-ops/stayflow-assets/main/stayflow-expenses-core.js?v=20261229-individual-saas-v1';
async function start(){
 var mount=root.querySelector('#sf-exp-form-mount, .sf-exp-form-inner');
 if(!mount)throw new Error('Create Expense modal mount point was not found.');
 var response=await fetch(rawBase+'stayflow-expense-form.html?v=2',{cache:'no-store',credentials:'omit'});
 if(!response.ok)throw new Error('Create Expense form request failed with HTTP '+response.status+'.');
 var content=await response.text();
 if(!content||content.indexOf('id="sf-exp-form"')<0||content.indexOf('id="sf-exp-submit"')<0)throw new Error('Create Expense form failed its content check.');
 mount.innerHTML=content;
 var form=document.getElementById('sf-exp-form'),submit=document.getElementById('sf-exp-submit');
 if(!form||!submit||submit.form!==form)throw new Error('Create Expense form was not inserted correctly.');
 var script=document.createElement('script');script.src=coreUrl;script.async=false;
 script.onload=function(){root.dataset.expensesLoaderComplete='1';};
 script.onerror=function(){var box=document.getElementById('sf-exp-unavailable');if(box){box.hidden=false;box.textContent='Expenses core JavaScript could not be loaded from GitHub.';}};
 document.body.appendChild(script);
}
start().catch(function(error){var box=document.getElementById('sf-exp-unavailable');if(box){box.hidden=false;box.textContent=error&&error.message?error.message:String(error);}var submit=document.getElementById('sf-exp-submit');if(submit)submit.disabled=true;console.error('StayFlow Expenses Loader:',error);});
})();